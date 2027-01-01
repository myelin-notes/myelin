use std::{
    collections::{HashMap, HashSet},
    str::FromStr,
    sync::atomic::{AtomicUsize, Ordering},
};

use iroh::{
    address_lookup::memory::MemoryLookup, endpoint::presets, protocol::Router, Endpoint, EndpointId,
};
use iroh_gossip::{
    api::{Event as GossipEvent, GossipSender},
    Gossip, TopicId,
};
use iroh_tickets::endpoint::EndpointTicket;
use n0_future::StreamExt;
use serde::Serialize;
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter, Manager};
use tokio::sync::{oneshot, Mutex, MutexGuard};

use crate::iroh_chunks::{split, Reassembler, GOSSIP_MAX_MESSAGE_SIZE};

pub struct IrohState {
    runtime: Mutex<Option<IrohRuntime>>,
    // Host/join calls waiting on `online()` without the lock; leave must not shut the runtime
    // down under them. Only changed while holding `runtime`.
    connecting: AtomicUsize,
    // Page loads each window has started.
    loads: std::sync::Mutex<HashMap<String, u64>>,
}

impl IrohState {
    pub fn new() -> Self {
        Self {
            runtime: Mutex::new(None),
            connecting: AtomicUsize::new(0),
            loads: Default::default(),
        }
    }

    fn page(&self, window: &str) -> Page {
        let load = self.loads.lock().unwrap().get(window).copied();
        (window.to_owned(), load.unwrap_or(0))
    }

    fn next_page(&self, window: &str) {
        *self.loads.lock().unwrap().entry(window.into()).or_default() += 1;
    }

    fn is_current(&self, page: &Page) -> bool {
        self.page(&page.0) == *page
    }

    /// Leaves the topics of pages that have been reloaded, which nothing else would ever leave.
    async fn leave_reloaded(&self) {
        let mut runtime = self.runtime.lock().await;
        if let Some(active) = runtime.as_mut() {
            let reloaded: Vec<String> = (active.owners.iter())
                .filter(|(_, page)| !self.is_current(page))
                .map(|(note_id, _)| note_id.clone())
                .collect();
            for note_id in reloaded {
                active.leave_note(&note_id);
            }
        }
        self.shut_down_if_idle(&mut runtime).await;
    }

    // An idle endpoint still pings its relay every 15s and re-probes the network every ~20s, which
    // keeps a mobile radio awake. Host and join start a fresh one on demand.
    async fn shut_down_if_idle(&self, runtime: &mut Option<IrohRuntime>) {
        let idle = runtime
            .as_ref()
            .is_some_and(|active| active.topics.is_empty());
        if idle && self.connecting.load(Ordering::SeqCst) == 0 {
            if let Some(idle) = runtime.take() {
                idle.shutdown().await;
            }
        }
    }

    /// Starts the runtime if needed and returns it locked once its endpoint is online.
    async fn lock_online(&self) -> Result<MutexGuard<'_, Option<IrohRuntime>>, String> {
        let endpoint = {
            let mut runtime = self.runtime.lock().await;
            if runtime.is_none() {
                *runtime = Some(IrohRuntime::start().await?);
            }
            self.connecting.fetch_add(1, Ordering::SeqCst);
            runtime
                .as_ref()
                .expect("runtime initialized")
                .endpoint
                .clone()
        };
        endpoint.online().await;
        let runtime = self.runtime.lock().await;
        self.connecting.fetch_sub(1, Ordering::SeqCst);
        Ok(runtime)
    }
}

/// A window and which of its page loads.
type Page = (String, u64);

struct IrohRuntime {
    endpoint: Endpoint,
    router: Router,
    gossip: Gossip,
    memory_lookup: MemoryLookup,
    topics: HashMap<String, ActiveTopic>,
    // The page each topic was attached for, by note ID.
    owners: HashMap<String, Page>,
}

struct ActiveTopic {
    transport_id: String,
    repository_id: Option<String>,
    sender: GossipSender,
    cancel: Option<oneshot::Sender<()>>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct NoteTransportPayload {
    note_id: String,
    transport_id: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct MessagePayload {
    note_id: String,
    transport_id: String,
    data: Vec<u8>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ConnectedPayload {
    note_id: String,
    transport_id: String,
    peer_id: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ErrorPayload {
    note_id: String,
    transport_id: String,
    message: String,
}

impl IrohRuntime {
    async fn start() -> Result<Self, String> {
        let memory_lookup = MemoryLookup::new();
        let endpoint = Endpoint::builder(presets::N0)
            .address_lookup(memory_lookup.clone())
            .bind()
            .await
            .map_err(|err| format!("Failed to bind iroh endpoint: {err}"))?;
        let gossip = Gossip::builder()
            .max_message_size(GOSSIP_MAX_MESSAGE_SIZE)
            .spawn(endpoint.clone());
        let router = Router::builder(endpoint.clone())
            .accept(iroh_gossip::ALPN, gossip.clone())
            .spawn();

        Ok(Self {
            endpoint,
            router,
            gossip,
            memory_lookup,
            topics: HashMap::new(),
            owners: HashMap::new(),
        })
    }

    async fn host(
        &mut self,
        app: &AppHandle,
        note_id: &str,
        live_secret: &str,
        transport_id: &str,
        repository: Option<(String, String)>,
    ) -> Result<String, String> {
        self.attach_topic(app, note_id, live_secret, transport_id, repository, vec![])
            .await?;
        Ok(EndpointTicket::new(self.endpoint.addr()).to_string())
    }

    async fn join(
        &mut self,
        app: &AppHandle,
        note_id: &str,
        live_secret: &str,
        transport_id: &str,
        ticket: &str,
        repository: Option<(String, String)>,
    ) -> Result<(), String> {
        let ticket = EndpointTicket::from_str(ticket.trim())
            .map_err(|err| format!("Invalid iroh ticket: {err}"))?;
        let endpoint_addr = ticket.endpoint_addr().clone();
        let bootstrap = vec![endpoint_addr.id];
        self.memory_lookup.add_endpoint_info(endpoint_addr);

        self.attach_topic(
            app,
            note_id,
            live_secret,
            transport_id,
            repository,
            bootstrap,
        )
        .await
    }

    /// Look up the topic, validate the transport, and clone out the sender so
    /// the caller can broadcast without holding the runtime mutex.
    fn sender_for(&self, note_id: &str, transport_id: &str) -> Result<GossipSender, String> {
        let topic = self
            .topics
            .get(note_id)
            .ok_or_else(|| "No active iroh topic for this note".to_string())?;

        if topic.transport_id != transport_id {
            return Err("Transport instance is no longer active".to_string());
        }

        Ok(topic.sender.clone())
    }

    fn leave(&mut self, note_id: &str, transport_id: &str) {
        let Some(topic) = self.topics.get(note_id) else {
            return;
        };

        if topic.transport_id != transport_id {
            return;
        }

        self.leave_note(note_id);
    }

    async fn attach_topic(
        &mut self,
        app: &AppHandle,
        note_id: &str,
        live_secret: &str,
        transport_id: &str,
        repository: Option<(String, String)>,
        bootstrap: Vec<EndpointId>,
    ) -> Result<(), String> {
        self.leave_note(note_id);

        let topic = self
            .gossip
            .subscribe(note_topic_id(live_secret, note_id), bootstrap)
            .await
            .map_err(|err| format!("Failed to join iroh topic: {err}"))?;
        let (sender, mut receiver) = topic.split();
        let (cancel_tx, mut cancel_rx) = oneshot::channel();

        let note_id_owned = note_id.to_string();
        let transport_id_owned = transport_id.to_string();
        let app_handle = app.clone();
        let repository_id = repository.as_ref().map(|(_, id)| id.clone());
        let repository_handle = repository.map(|(handle, _)| handle);
        let initial_sender = sender.clone();

        // Each joined note gets its own receiver task so transport events remain scoped.
        tauri::async_runtime::spawn(async move {
            let mut reassembler = Reassembler::default();
            let mut peers = HashSet::<EndpointId>::new();
            let mut emit_disconnect_on_exit = false;

            loop {
                tokio::select! {
                    _ = &mut cancel_rx => {
                        break;
                    }
                    event = receiver.next() => {
                        match event {
                            Some(Ok(GossipEvent::NeighborUp(peer_id))) => {
                                if peers.insert(peer_id) {
                                    if let Some(handle) = &repository_handle {
                                        match crate::repository_engine::live_state_message(&app_handle, handle, &note_id_owned).await {
                                            Ok(data) => {
                                                if let Err(error) = broadcast(&initial_sender, data).await {
                                                    let _ = emit_error(&app_handle, &note_id_owned, &transport_id_owned, error);
                                                }
                                            }
                                            Err(error) => { let _ = emit_error(&app_handle, &note_id_owned, &transport_id_owned, error); }
                                        }
                                    }
                                    let _ = emit_connected(
                                        &app_handle,
                                        &note_id_owned,
                                        &transport_id_owned,
                                        peer_id,
                                    );
                                }
                            }
                            Some(Ok(GossipEvent::NeighborDown(peer_id))) => {
                                peers.remove(&peer_id);
                                if peers.is_empty() {
                                    let _ = emit_disconnected(
                                        &app_handle,
                                        &note_id_owned,
                                        &transport_id_owned,
                                    );
                                    break;
                                }
                            }
                            Some(Ok(GossipEvent::Received(message))) => {
                                let Some(data) = reassembler.push(message.content) else {
                                    continue;
                                };
                                if let Some(handle) = &repository_handle {
                                    match crate::repository_engine::receive_live_message(&app_handle, handle, &note_id_owned, &data).await {
                                        Ok(None) => {}
                                        Ok(Some(answers)) => {
                                            for answer in answers {
                                                if let Err(error) = broadcast(&initial_sender, answer).await {
                                                    let _ = emit_error(&app_handle, &note_id_owned, &transport_id_owned, error);
                                                }
                                            }
                                            continue;
                                        }
                                        Err(error) => {
                                            let _ = emit_error(&app_handle, &note_id_owned, &transport_id_owned, error);
                                            continue;
                                        }
                                    }
                                }
                                let _ = emit_message(
                                    &app_handle,
                                    &note_id_owned,
                                    &transport_id_owned,
                                    data,
                                );
                            }
                            Some(Ok(GossipEvent::Lagged)) => {
                                let _ = emit_error(
                                    &app_handle,
                                    &note_id_owned,
                                    &transport_id_owned,
                                    "Iroh gossip receiver lagged; reconnect to resume live sync."
                                        .to_string(),
                                );
                                emit_disconnect_on_exit = true;
                                break;
                            }
                            Some(Err(err)) => {
                                let _ = emit_error(
                                    &app_handle,
                                    &note_id_owned,
                                    &transport_id_owned,
                                    format!("Iroh gossip topic failed: {err}"),
                                );
                                emit_disconnect_on_exit = true;
                                break;
                            }
                            None => {
                                emit_disconnect_on_exit = true;
                                break;
                            }
                        }
                    }
                }
            }

            if emit_disconnect_on_exit {
                let _ = emit_disconnected(&app_handle, &note_id_owned, &transport_id_owned);
            }
        });

        self.topics.insert(
            note_id.to_string(),
            ActiveTopic {
                transport_id: transport_id.to_string(),
                repository_id,
                sender,
                cancel: Some(cancel_tx),
            },
        );

        Ok(())
    }

    /// Closes the endpoint along with its relay connection and periodic network probes.
    async fn shutdown(self) {
        if let Err(err) = self.router.shutdown().await {
            eprintln!("[iroh] shutdown failed: {err}");
        }
    }

    fn leave_note(&mut self, note_id: &str) {
        self.owners.remove(note_id);
        if let Some(mut topic) = self.topics.remove(note_id) {
            drop(topic.sender);
            if let Some(cancel) = topic.cancel.take() {
                let _ = cancel.send(());
            }
        }
    }
}

// Gossip closes the peer connection on an oversized message while still reporting success, so every
// send must go through here.
async fn broadcast(sender: &GossipSender, data: Vec<u8>) -> Result<(), String> {
    for frame in split(data)? {
        sender
            .broadcast(frame)
            .await
            .map_err(|err| err.to_string())?;
    }
    Ok(())
}

fn note_topic_id(live_secret: &str, note_id: &str) -> TopicId {
    let hash = Sha256::digest(format!("{live_secret}\0{note_id}").as_bytes());
    let mut bytes = [0u8; 32];
    bytes.copy_from_slice(&hash);
    TopicId::from_bytes(bytes)
}

fn emit_message(
    app: &AppHandle,
    note_id: &str,
    transport_id: &str,
    data: Vec<u8>,
) -> Result<(), tauri::Error> {
    app.emit(
        "iroh-message",
        MessagePayload {
            note_id: note_id.to_string(),
            transport_id: transport_id.to_string(),
            data,
        },
    )
}

fn emit_connected(
    app: &AppHandle,
    note_id: &str,
    transport_id: &str,
    peer_id: EndpointId,
) -> Result<(), tauri::Error> {
    app.emit(
        "iroh-connected",
        ConnectedPayload {
            note_id: note_id.to_string(),
            transport_id: transport_id.to_string(),
            peer_id: peer_id.to_string(),
        },
    )
}

fn emit_disconnected(
    app: &AppHandle,
    note_id: &str,
    transport_id: &str,
) -> Result<(), tauri::Error> {
    app.emit(
        "iroh-disconnected",
        NoteTransportPayload {
            note_id: note_id.to_string(),
            transport_id: transport_id.to_string(),
        },
    )
}

fn emit_error(
    app: &AppHandle,
    note_id: &str,
    transport_id: &str,
    message: String,
) -> Result<(), tauri::Error> {
    app.emit(
        "iroh-error",
        ErrorPayload {
            note_id: note_id.to_string(),
            transport_id: transport_id.to_string(),
            message,
        },
    )
}

/// A window's page has started to load, so what the one before it joined is left.
pub(crate) fn page_started(app: &AppHandle, window: &str) {
    app.state::<IrohState>().next_page(window);
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        app.state::<IrohState>().leave_reloaded().await;
    });
}

const RELOADED: &str = "The page that opened live sync was reloaded";

#[tauri::command]
pub async fn iroh_host(
    webview: tauri::Webview,
    state: tauri::State<'_, IrohState>,
    note_id: String,
    live_secret: String,
    transport_id: String,
    repository_handle: Option<String>,
) -> Result<String, String> {
    // Before anything is awaited, during which the page may be reloaded.
    let page = state.page(webview.label());
    let app = webview.app_handle().clone();
    let repository = match repository_handle {
        Some(handle) => {
            let id = crate::repository_engine::repository_identity(&app, &handle).await?;
            Some((handle, id))
        }
        None => None,
    };
    let mut runtime = state.lock_online().await?;
    if !state.is_current(&page) {
        state.shut_down_if_idle(&mut runtime).await;
        return Err(RELOADED.into());
    }
    let active = runtime.as_mut().expect("runtime initialized");
    let ticket = active
        .host(&app, &note_id, &live_secret, &transport_id, repository)
        .await?;
    active.owners.insert(note_id, page);
    Ok(ticket)
}

#[tauri::command]
pub async fn iroh_join(
    webview: tauri::Webview,
    state: tauri::State<'_, IrohState>,
    note_id: String,
    live_secret: String,
    transport_id: String,
    ticket: String,
    repository_handle: Option<String>,
) -> Result<(), String> {
    let page = state.page(webview.label());
    let app = webview.app_handle().clone();
    let repository = match repository_handle {
        Some(handle) => {
            let id = crate::repository_engine::repository_identity(&app, &handle).await?;
            Some((handle, id))
        }
        None => None,
    };
    let mut runtime = state.lock_online().await?;
    if !state.is_current(&page) {
        state.shut_down_if_idle(&mut runtime).await;
        return Err(RELOADED.into());
    }
    let active = runtime.as_mut().expect("runtime initialized");
    active
        .join(
            &app,
            &note_id,
            &live_secret,
            &transport_id,
            &ticket,
            repository,
        )
        .await?;
    active.owners.insert(note_id, page);
    Ok(())
}

pub(crate) async fn broadcast_document(
    app: &AppHandle,
    repository_id: &str,
    note_id: &str,
    update: Vec<u8>,
    lineage: Option<myelin_core::doc::Lineage>,
) {
    let state = app.state::<IrohState>();
    let sender = {
        let runtime = state.runtime.lock().await;
        runtime
            .as_ref()
            .and_then(|runtime| runtime.topics.get(note_id))
            .filter(|topic| topic.repository_id.as_deref() == Some(repository_id))
            .map(|topic| topic.sender.clone())
    };
    if let Some(sender) = sender {
        let data = crate::repository_engine::document_message(&update, lineage.as_ref());
        if let Err(error) = broadcast(&sender, data).await {
            crate::error_report::report_error(
                app,
                "IrohTransport",
                "Native document broadcast failed",
                error,
            );
        }
    }
}

#[tauri::command]
pub async fn iroh_send(
    state: tauri::State<'_, IrohState>,
    note_id: String,
    transport_id: String,
    data: Vec<u8>,
) -> Result<(), String> {
    let sender = {
        let mut runtime = state.runtime.lock().await;
        let runtime = runtime
            .as_mut()
            .ok_or_else(|| "Iroh transport is not initialized".to_string())?;
        runtime.sender_for(&note_id, &transport_id)?
    };

    let size = data.len();
    match broadcast(&sender, data).await {
        Ok(()) => {
            eprintln!("[iroh] broadcast {size} bytes on note {note_id}");
            Ok(())
        }
        Err(err) => {
            eprintln!("[iroh] broadcast failed ({size} bytes): {err}");
            Err(format!("Failed to broadcast iroh message: {err}"))
        }
    }
}

#[tauri::command]
pub async fn iroh_leave(
    state: tauri::State<'_, IrohState>,
    note_id: String,
    transport_id: String,
) -> Result<(), String> {
    let mut runtime = state.runtime.lock().await;
    let Some(active) = runtime.as_mut() else {
        return Ok(());
    };
    active.leave(&note_id, &transport_id);
    state.shut_down_if_idle(&mut runtime).await;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A runtime that reaches no relay and publishes its address nowhere.
    async fn offline() -> IrohRuntime {
        let endpoint = Endpoint::builder(presets::Minimal)
            .relay_mode(iroh::RelayMode::Disabled)
            .bind()
            .await
            .unwrap();
        let gossip = Gossip::builder().spawn(endpoint.clone());
        IrohRuntime {
            router: Router::builder(endpoint.clone()).spawn(),
            endpoint,
            gossip,
            memory_lookup: MemoryLookup::new(),
            topics: HashMap::new(),
            owners: HashMap::new(),
        }
    }

    async fn attach(state: &IrohState, note_id: &str, window: &str) {
        let page = state.page(window);
        let mut runtime = state.runtime.lock().await;
        let active = runtime.as_mut().unwrap();
        let topic = active
            .gossip
            .subscribe(note_topic_id("secret", note_id), vec![])
            .await
            .unwrap();
        let topic = ActiveTopic {
            transport_id: note_id.into(),
            repository_id: None,
            sender: topic.split().0,
            cancel: None,
        };
        active.topics.insert(note_id.into(), topic);
        active.owners.insert(note_id.into(), page);
    }

    #[tokio::test]
    async fn a_reload_leaves_what_the_old_page_joined_and_nothing_else() {
        let state = IrohState::new();
        *state.runtime.lock().await = Some(offline().await);
        attach(&state, "old", "main").await;
        attach(&state, "other-window", "other").await;

        state.next_page("main");
        attach(&state, "new", "main").await;
        state.leave_reloaded().await;

        let mut left: Vec<String> = (state.runtime.lock().await.as_ref().unwrap())
            .topics
            .keys()
            .cloned()
            .collect();
        left.sort();
        assert_eq!(left, ["new", "other-window"]);

        state.next_page("main");
        state.next_page("other");
        state.leave_reloaded().await;
        assert!(state.runtime.lock().await.is_none());
    }

    #[test]
    fn topic_depends_on_secret() {
        assert_ne!(note_topic_id("a", "note"), note_topic_id("b", "note"));
        assert_eq!(note_topic_id("a", "note"), note_topic_id("a", "note"));
    }
}
