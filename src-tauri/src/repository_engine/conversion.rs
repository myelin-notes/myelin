//! Turns canvases from before version 1 into version 1.
use super::{
    document, media,
    store::{self, file_name, FileWrite},
    Changes, DocumentNotification, Store,
};
use crate::repository_metadata::{Node, CANVAS_FILE_TYPE};
use base64::{engine::general_purpose::STANDARD, Engine};
use migrate::{output, Legacy, Media, Refused};
use serde::Serialize;
use serde_json::json;
use std::{
    collections::{BTreeMap, BTreeSet},
    fs, io,
    panic::{catch_unwind, AssertUnwindSafe},
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, AtomicUsize, Ordering},
        Arc, Mutex,
    },
};
use tauri::{AppHandle, Emitter};

pub(super) const CANCELLED: &str = "Conversion cancelled";

// Text nested to the limit of the format needs more than a pool thread has.
const STACK_BYTES: usize = 64 << 20;

// The app words these; see `conversionProblems` in the editor's messages.
const MISSING: &str = "missing";
const DAMAGED: &str = "damaged";
const NEWER: &str = "newer";
const WOULD_LOSE: &str = "would-lose-content";
const FAILED: &str = "failed";
// Of a note the app died converting, which only a retry takes again.
const CRASHED: &str = "crashed";
// Names the note being converted.
const CONVERTING: &str = ".converting";
// Of a note that was converted itself, or may yet be.
const VERSION: &str = "version";
const MISSING_MEDIA: &str = "missing-media";

/// Runs `work` where `convert` has room, and gives its answer or `None` when it panicked.
pub(super) fn with_large_stack<T: Send>(work: impl FnOnce() -> T + Send) -> Result<T, String> {
    std::thread::scope(|scope| {
        std::thread::Builder::new()
            .name("canvas-conversion".into())
            .stack_size(STACK_BYTES)
            .spawn_scoped(scope, work)
            .map_err(|error| format!("Could not start the conversion: {error}"))?
            .join()
            .map_err(|_| FAILED.into())
    })
}

/// Reads media by hash; `None` when it is not there.
pub(super) struct MediaReader<F>(pub F);

impl<F: Fn(&str) -> Option<Vec<u8>>> Media for MediaReader<F> {
    fn read(&self, digest: &str) -> io::Result<Option<Vec<u8>>> {
        Ok((self.0)(digest))
    }
}

pub(super) struct Converted {
    pub bytes: Vec<u8>,
    /// What the old document held inside, by hash. It must be stored before the document.
    pub media: Vec<(String, Vec<u8>)>,
}

/// Call it in `with_large_stack`. The error is one of the codes above.
pub(super) fn convert(
    base: Option<&[u8]>,
    updates: &[Vec<u8>],
    media: &dyn Media,
) -> Result<Converted, &'static str> {
    catch_unwind(AssertUnwindSafe(|| {
        let legacy = Legacy::open(base, updates).map_err(|refused| match refused {
            Refused::Missing => MISSING,
            Refused::UnsupportedVersion => NEWER,
            _ => DAMAGED,
        })?;
        let converted = migrate::convert(&legacy, media).map_err(|_| FAILED)?;
        let validation = output::validate(&legacy, &converted, media);
        if !output::publishable(validation, &converted.report) {
            return Err(WOULD_LOSE);
        }
        Ok(Converted {
            bytes: converted.bytes,
            media: converted.media,
        })
    }))
    .unwrap_or(Err(FAILED))
}

/// `convert` for a document this app has just built from another program's file, which therefore
/// has no original to compare the result with. `None` when it cannot be stored.
pub(super) fn convert_import(document: &[u8]) -> Option<Converted> {
    let convert = || {
        let legacy = Legacy::open(Some(document), &[] as &[Vec<u8>]).ok()?;
        let converted = migrate::convert(&legacy, &MediaReader(|_: &str| None)).ok()?;
        Some(Converted {
            bytes: converted.bytes,
            media: converted.media,
        })
    };
    with_large_stack(convert).ok()?
}

/// One run over a library, which its caller can follow and cancel.
pub(super) struct Conversion {
    cancelled: AtomicBool,
    completed: AtomicUsize,
    total: AtomicUsize,
    changed: Box<dyn Fn() + Send + Sync>,
    marker: Mutex<Option<PathBuf>>,
}

#[derive(Clone, Serialize)]
pub(super) struct Progress {
    completed: usize,
    total: usize,
}

impl Conversion {
    /// `changed` runs whenever `progress` has something new.
    pub fn new(changed: impl Fn() + Send + Sync + 'static) -> Self {
        Self {
            cancelled: AtomicBool::new(false),
            completed: AtomicUsize::new(0),
            total: AtomicUsize::new(0),
            changed: Box::new(changed),
            marker: Mutex::new(None),
        }
    }

    pub fn progress(&self) -> Progress {
        Progress {
            completed: self.completed.load(Ordering::Relaxed),
            total: self.total.load(Ordering::Relaxed),
        }
    }

    pub fn cancel(&self) {
        self.cancelled.store(true, Ordering::Relaxed);
    }

    pub fn check(&self) -> Result<(), String> {
        if self.cancelled.load(Ordering::Relaxed) {
            return Err(CANCELLED.into());
        }
        Ok(())
    }

    /// Before each document. The error means the run was cancelled.
    pub fn step(&self, done: usize, total: usize) -> Result<(), String> {
        self.check()?;
        self.completed.store(done, Ordering::Relaxed);
        self.total.store(total, Ordering::Relaxed);
        (self.changed)();
        Ok(())
    }

    /// `step` for the note `id`, which stays marked on disk until `unmark`.
    pub fn start(&self, root: &Path, id: &str, done: usize, total: usize) -> Result<(), String> {
        {
            let mut marker = self.marker.lock().unwrap();
            self.check()?;
            let path = root.join(CONVERTING);
            store::atomic_write(&path, id.as_bytes())?;
            *marker = Some(path);
        }
        self.step(done, total).inspect_err(|_| self.unmark())
    }

    pub fn unmark(&self) {
        if let Some(path) = self.marker.lock().unwrap().take() {
            let _ = fs::remove_file(path);
        }
    }

    /// For a quit, which is not the note's fault.
    pub fn abandon(&self) {
        self.cancel();
        self.unmark();
    }
}

/// Opens a repository that nothing holds yet. A note still marked was being converted when the app
/// died, so conversion leaves it alone from then on.
pub(super) fn open_store(root: PathBuf, remote: bool) -> Result<Store, String> {
    let mut store = Store::open(root, remote)?;
    let marker = store.root.join(CONVERTING);
    if let Ok(id) = fs::read_to_string(&marker) {
        // One this device does not have yet counts too.
        if store.manifest.file(&id).is_none_or(is_legacy) {
            store.sync.unconverted.insert(id, CRASHED.into());
            store.commit(Vec::new())?;
        }
        let _ = fs::remove_file(marker);
    }
    Ok(store)
}

pub(super) fn keep_crashed(unconverted: &mut BTreeMap<String, String>) {
    unconverted.retain(|_, reason| reason == CRASHED);
}

pub(super) fn is_legacy(node: &Node) -> bool {
    node.is_file() && node.is_canvas() && node.file_type.as_deref() != Some(CANVAS_FILE_TYPE)
}

/// Makes `node` the record of the version 1 document `bytes`.
pub(super) fn mark_converted(node: &mut Node, bytes: &[u8]) {
    node.file_type = Some(CANVAS_FILE_TYPE.into());
    if node.system_kind() == Some("file-version") {
        if let Some(system) = &mut node.system {
            system["sourceFileType"] = json!(CANVAS_FILE_TYPE);
            system["sourceRevision"] = json!(store::revision(bytes));
            system["byteLength"] = json!(bytes.len());
        }
    }
}

/// Whether a version 1 document names media that is not there or not what its name says.
pub(super) fn lacks_media(document: &[u8], read: impl Fn(&str) -> Option<Vec<u8>>) -> bool {
    let references = document::media_references(document).unwrap_or_default();
    references
        .iter()
        .any(|hash| read(hash).is_none_or(|bytes| media::hash(&bytes) != *hash))
}

/// The canvases of `SyncState::incomplete` that still lack media, which `read` finds.
pub(super) fn still_incomplete(
    store: &Store,
    read: impl Fn(&str) -> Option<Vec<u8>>,
) -> BTreeSet<String> {
    let incomplete = store.sync.incomplete.iter();
    incomplete
        .filter(|id| {
            let node = store.manifest.file(id);
            let document = node.and_then(|node| store.read_file(node).ok());
            document.is_some_and(|document| lacks_media(&document, &read))
        })
        .cloned()
        .collect()
}

struct Pending {
    id: String,
    base: Option<Vec<u8>>,
    updates: Vec<Vec<u8>>,
}

fn pending(store: &Store, id: &str) -> Result<Option<Pending>, String> {
    let Some(node) = store.manifest.file(id).filter(|node| is_legacy(node)) else {
        return Ok(None);
    };
    let (base, updates) = store.stored_canvas(node)?;
    Ok(Some(Pending {
        id: id.into(),
        base,
        updates,
    }))
}

fn finish(
    store: &mut Store,
    source: &Pending,
    result: Result<Converted, &'static str>,
    changes: &mut Changes,
) -> Result<(), String> {
    let id = &source.id;
    // Edited or deleted meanwhile: it is still legacy, and the next run finds it.
    let unchanged = pending(store, id)?
        .is_some_and(|now| now.base == source.base && now.updates == source.updates);
    if !unchanged {
        return Ok(());
    }
    let converted = match result {
        Ok(converted) => converted,
        Err(reason) => {
            store.sync.unconverted.insert(id.clone(), reason.into());
            return store.commit(Vec::new());
        }
    };
    store.keep_original(id)?;
    store.transaction_active = true;
    for (hash, bytes) in &converted.media {
        store.stage_media(hash, bytes)?;
    }
    if lacks_media(&converted.bytes, |hash| store.read_media(hash)) {
        store.sync.incomplete.insert(id.clone());
    }
    let links = document::links(&document::decode(&converted.bytes)?);
    let node = store
        .manifest
        .node_mut(id)
        .ok_or("Unknown repository node")?;
    mark_converted(node, &converted.bytes);
    let write = FileWrite {
        name: file_name(node)?,
        bytes: Some(STANDARD.encode(&converted.bytes)),
    };
    if node.system.is_none() {
        store.manifest.set_links(id, links);
    }
    store.mark_node(id);
    store.documents.remove(id);
    store.converted.insert(id.clone());
    store.sync.unconverted.remove(id);
    let generation = uuid::Uuid::new_v4().to_string();
    store
        .sync
        .document_generations
        .insert(id.clone(), generation.clone());
    store.commit(vec![write])?;
    changes.changed.push(id.clone());
    changes.documents.push(DocumentNotification {
        node_id: id.clone(),
        bytes: Vec::new(),
        source_session: None,
        origin: "repository".into(),
        generation,
        lineage: None,
        replacement: true,
    });
    Ok(())
}

impl super::RepositoryEngine {
    /// Converts the whole library. One that syncs is converted as part of a sync, so that every
    /// device ends up with the same documents.
    /// `retry` also takes the notes that the app died converting.
    pub(super) async fn convert_library(
        self: &Arc<Self>,
        app: &AppHandle,
        retry: bool,
    ) -> Result<(), String> {
        let (engine, status) = (Arc::downgrade(self), app.clone());
        let run = Arc::new(Conversion::new(move || {
            let (engine, app) = (engine.clone(), status.clone());
            tauri::async_runtime::spawn(async move {
                if let Some(engine) = engine.upgrade() {
                    let _ = app.emit("repository-status", engine.status().await);
                }
            });
        }));
        {
            let mut current = self.conversion.lock().unwrap();
            if current.is_some() {
                return Err("The library is already being converted".into());
            }
            *current = Some(run.clone());
        }
        let prepared = match retry {
            true => self.retry_crashed().await,
            false => Ok(()),
        };
        let result = match prepared.and(self.with_store(|store| Ok(store.remote)).await) {
            Ok(true) => self.convert_synced(app, &run).await,
            Ok(false) => match self.convert_local(run).await {
                Ok(changes) => {
                    self.emit_changes(app, changes).await;
                    Ok(())
                }
                Err(error) => Err(error),
            },
            Err(error) => Err(error),
        };
        *self.conversion.lock().unwrap() = None;
        let _ = app.emit("repository-status", self.status().await);
        result
    }

    /// Lets the next conversion take the notes it has been leaving alone.
    pub(super) async fn retry_crashed(&self) -> Result<(), String> {
        // A sync under way would publish the list it started with.
        let _network = self.network_lock.lock().await;
        self.with_store(|store| {
            store.sync.unconverted.retain(|_, reason| reason != CRASHED);
            store.commit(Vec::new())
        })
        .await
    }

    async fn convert_synced(&self, app: &AppHandle, run: &Arc<Conversion>) -> Result<(), String> {
        if self.source.lock().await.is_none() {
            return Err("The repository is not connected".into());
        }
        let mut attempts = 0;
        loop {
            attempts += 1;
            match self.synchronize(app, true, Some(run.clone())).await {
                // Another device published first: start again from what it left.
                Err(error) if attempts < 3 && error.ends_with("retrying") => {}
                result => return result,
            }
        }
    }

    pub(super) fn cancel_conversion(&self) {
        if let Some(run) = &*self.conversion.lock().unwrap() {
            run.cancel();
        }
    }

    /// Converts a library that is only on this device, one note at a time, so an interrupted run
    /// leaves every note whole and the next run goes on from there.
    pub(super) async fn convert_local(&self, run: Arc<Conversion>) -> Result<Changes, String> {
        let _network = self.network_lock.lock().await;
        let (root, ids) = self
            .with_store(|store| {
                let nodes = store.manifest.nodes.iter();
                let ids: Vec<String> = nodes
                    .filter(|(id, node)| {
                        let reason = store.sync.unconverted.get(*id);
                        is_legacy(node) && reason.is_none_or(|reason| reason != CRASHED)
                    })
                    .map(|(id, _)| id.clone())
                    .collect();
                Ok((store.root.clone(), ids))
            })
            .await?;
        let mut changes = Changes::default();
        for (done, id) in ids.iter().enumerate() {
            // What is converted stays so.
            match run.start(&root, id, done, ids.len()) {
                Err(error) if error == CANCELLED => return Ok(changes),
                started => started?,
            }
            let found = self.convert_note(id.clone()).await;
            run.unmark();
            let found = found?;
            changes.changed.extend(found.changed);
            changes.documents.extend(found.documents);
        }
        let _ = run.step(ids.len(), ids.len());
        Ok(changes)
    }

    async fn convert_note(&self, id: String) -> Result<Changes, String> {
        let Some(source) = self.with_store(move |store| pending(store, &id)).await? else {
            return Ok(Changes::default());
        };
        let store = self.store.clone();
        let (source, result) = tauri::async_runtime::spawn_blocking(move || {
            let media = MediaReader(|hash: &str| store.lock().ok()?.read_media(hash));
            let result =
                with_large_stack(|| convert(source.base.as_deref(), &source.updates, &media));
            (source, result)
        })
        .await
        .map_err(|error| error.to_string())?;
        let result = result?;
        self.with_store(move |store| {
            let mut changes = Changes::default();
            finish(store, &source, result, &mut changes)?;
            Ok(changes)
        })
        .await
    }

    /// Converts a canvas that is not in the library, such as one in an old export.
    pub(super) async fn convert_canvas(&self, bytes: Vec<u8>) -> Result<Vec<u8>, String> {
        let store = self.store.clone();
        let converted = tauri::async_runtime::spawn_blocking(move || {
            let media = MediaReader(|hash: &str| store.lock().ok()?.read_media(hash));
            with_large_stack(|| convert(Some(&bytes), &[], &media))
        })
        .await
        .map_err(|error| error.to_string())??
        .map_err(str::to_owned)?;
        self.with_store(move |store| {
            for (_, bytes) in &converted.media {
                store.put_media(bytes)?;
            }
            Ok(converted.bytes)
        })
        .await
    }
}

/// Why sync cannot take a legacy canvas, when a conversion would not change that.
fn stuck(store: &Store, id: &str) -> Option<&'static str> {
    let reason = store.sync.skipped.get(id)?;
    match reason.as_str() {
        // An edit to a note another device has converted: the next conversion takes it.
        document::FORMAT_MISMATCH => None,
        document::UNREADABLE => Some(DAMAGED),
        _ => Some(FAILED),
    }
}

/// Canvases that wait for a conversion, those it could not take left out.
pub(super) fn legacy_notes(store: &Store) -> usize {
    let nodes = store.manifest.nodes.iter();
    nodes
        .filter(|(id, node)| {
            is_legacy(node)
                && !store.sync.unconverted.contains_key(*id)
                && stuck(store, id).is_none()
        })
        .count()
}

/// What conversion could not do for each note, as a code the app words. A version counts as its
/// note's.
pub(super) fn unconverted_notes(store: &Store) -> BTreeMap<String, String> {
    let incomplete = (store.sync.incomplete.iter()).map(|id| (id, MISSING_MEDIA));
    let stuck = (store.sync.skipped.keys()).filter_map(|id| Some((id, stuck(store, id)?)));
    let refused = (store.sync.unconverted.iter()).map(|(id, reason)| (id, reason.as_str()));
    let left = stuck.chain(refused).filter(|(id, _)| {
        let node = store.manifest.file(id);
        node.is_some_and(is_legacy)
    });
    let (versions, own): (Vec<_>, Vec<_>) = left.partition(|(id, _)| {
        let node = store.manifest.file(id);
        node.is_some_and(|node| node.system.is_some())
    });
    let versions = versions.into_iter().map(|(id, _)| (id, VERSION));
    let mut notes = BTreeMap::new();
    // The later problem of a note is the worse one.
    for (id, reason) in incomplete.chain(versions).chain(own) {
        let Some(node) = store.manifest.file(id) else {
            continue;
        };
        let note = match node.system.as_ref() {
            Some(system) => system["sourceFileId"].as_str(),
            None => Some(id.as_str()),
        };
        if let Some(note) = note.filter(|note| store.manifest.file(note).is_some()) {
            notes.insert(note.to_owned(), reason.to_owned());
        }
    }
    notes
}
