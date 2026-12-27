use super::{document, Changes, RepositoryEngine, RepositoryOperation, Store};
use base64::{engine::general_purpose::STANDARD, Engine as _};
use myelin_core::doc::{Lineage, Relation};
use std::time::{Duration, Instant};

const LEGACY_DOCUMENT: u8 = 1;
// 2 is presence, handled by the webview, and 3 a piece of a larger message.
// Releases without version 1 ignore every message below, so none of it can reach a legacy document.
/// An edit, behind the length and bytes of the sender's lineage with the edit in it.
const DOCUMENT: u8 = 4;
const MEDIA_REQUEST: u8 = 5;
const MEDIA: u8 = 6;
/// A complete version 1 document rather than an edit.
const WHOLE_DOCUMENT: u8 = 7;
/// Asks for what the sender, whose lineage this is, has missed.
const DOCUMENT_REQUEST: u8 = 8;

const ASK_AGAIN: Duration = Duration::from_secs(2);

fn message(tag: u8, payload: &[u8]) -> Vec<u8> {
    [&[tag], payload].concat()
}

pub(crate) fn document_message(update: &[u8], lineage: Option<&Lineage>) -> Vec<u8> {
    match lineage {
        _ if !document::has_canvas_header(update) => message(LEGACY_DOCUMENT, update),
        None => message(WHOLE_DOCUMENT, update),
        Some(lineage) => {
            let lineage = lineage.encode();
            let length = (lineage.len() as u32).to_le_bytes();
            message(DOCUMENT, &[&length, lineage.as_slice(), update].concat())
        }
    }
}

fn read_edit(payload: &[u8]) -> Result<(Lineage, &[u8]), String> {
    const INVALID: &str = "Invalid live edit";
    let (length, rest) = payload.split_first_chunk::<4>().ok_or(INVALID)?;
    let (lineage, update) = rest
        .split_at_checked(u32::from_le_bytes(*length) as usize)
        .ok_or(INVALID)?;
    Ok((Lineage::decode(lineage).map_err(|_| INVALID)?, update))
}

enum Fit {
    /// Applies, as long as the document keeps this generation.
    Yes(Option<String>),
    /// Of another copy of the note, which was restored since if this is true.
    No { restored: bool },
}

fn fit(store: &mut Store, id: &str, theirs: Option<&Lineage>) -> Result<Fit, String> {
    // A device without version 1 keeps sending its own copy of a converted note.
    let relation = match (document::lineage(store.doc(id)?), theirs) {
        (None, None) => Relation::Same,
        (Some(ours), Some(theirs)) => theirs.relation(&ours),
        _ => Relation::Unrelated,
    };
    Ok(match relation {
        Relation::Same => Fit::Yes(store.sync.document_generations.get(id).cloned()),
        other => Fit::No {
            restored: other == Relation::Newer,
        },
    })
}

fn cited(store: &mut Store, node_id: &str) -> Result<Vec<String>, String> {
    document::media_references(&document::bytes(store.doc(node_id)?))
}

fn request_missing(store: &Store, hashes: Vec<String>) -> Vec<Vec<u8>> {
    hashes
        .iter()
        .filter(|hash| store.media_path(hash).is_none())
        .map(|hash| message(MEDIA_REQUEST, hash.as_bytes()))
        .collect()
}

impl RepositoryEngine {
    fn may_ask(&self, node_id: &str) -> bool {
        let mut asked = self.asked.lock().unwrap();
        let now = Instant::now();
        asked.retain(|_, at| now.duration_since(*at) < ASK_AGAIN);
        let free = !asked.contains_key(node_id);
        if free {
            asked.insert(node_id.to_owned(), now);
        }
        free
    }

    /// Takes one message about an open note and returns what to answer. `None` when it is not for
    /// the engine.
    pub(super) async fn receive(
        &self,
        node_id: &str,
        received: &[u8],
    ) -> Result<Option<(Changes, Vec<Vec<u8>>)>, String> {
        let Some((&tag, payload)) = received.split_first() else {
            return Ok(None);
        };
        let id = node_id.to_owned();
        match tag {
            LEGACY_DOCUMENT | DOCUMENT | WHOLE_DOCUMENT => {
                let nothing = || Ok(Some((Changes::default(), Vec::new())));
                let (theirs, update) = match tag {
                    DOCUMENT => {
                        let (lineage, update) = read_edit(payload)?;
                        (Some(lineage), update)
                    }
                    WHOLE_DOCUMENT => (Some(document::load_v1(payload)?.lineage()), payload),
                    _ => (None, payload),
                };
                if document::has_canvas_header(update) != theirs.is_some() {
                    return nothing();
                }
                let sent = theirs.clone();
                let generation = match self
                    .with_store(move |store| fit(store, &id, sent.as_ref()))
                    .await?
                {
                    Fit::Yes(generation) => generation,
                    // Syncing fetches the restored copy, and keeps edits it never had apart.
                    Fit::No { restored: true } if self.may_ask(node_id) => {
                        let mut changes = Changes::default();
                        changes.wake_remote = true;
                        return Ok(Some((changes, Vec::new())));
                    }
                    Fit::No { .. } => return nothing(),
                };
                let applied = self
                    .operate(RepositoryOperation::UpdateDocument {
                        node_id: node_id.into(),
                        update_base64: STANDARD.encode(update),
                        origin: "peer".into(),
                        generation,
                        source_session: None,
                    })
                    .await;
                let changes = match applied {
                    Ok((_, changes)) => changes,
                    Err(error) if error == document::REPLACED => return nothing(),
                    Err(error) => return Err(error),
                };
                let Some(theirs) = theirs else {
                    return Ok(Some((changes, Vec::new())));
                };
                let cited = document::media_references(update)?;
                let id = node_id.to_owned();
                let (mut requests, missed) = self
                    .with_store(move |store| {
                        let ours = document::lineage(store.doc(&id)?);
                        let missed = ours.filter(|ours| !ours.covers(&theirs));
                        Ok((request_missing(store, cited), missed))
                    })
                    .await?;
                match missed {
                    Some(ours) if self.may_ask(node_id) => {
                        requests.push(message(DOCUMENT_REQUEST, &ours.encode()));
                    }
                    Some(_) => {}
                    None => {
                        self.asked.lock().unwrap().remove(node_id);
                    }
                }
                Ok(Some((changes, requests)))
            }
            DOCUMENT_REQUEST => {
                let theirs = Lineage::decode(payload).map_err(|_| "Invalid live request")?;
                let answer = self
                    .with_store(move |store| {
                        let canvas = store.doc(&id)?;
                        let Some(ours) = document::lineage(canvas) else {
                            return Ok(Vec::new());
                        };
                        if ours.relation(&theirs) != Relation::Same || theirs.covers(&ours) {
                            return Ok(Vec::new());
                        }
                        let (update, _) = document::diff(canvas, Some(&theirs.state_vector()))?;
                        Ok(vec![document_message(&update, Some(&ours))])
                    })
                    .await?;
                Ok(Some((Changes::default(), answer)))
            }
            MEDIA_REQUEST => {
                let hash = String::from_utf8(payload.to_vec()).map_err(|_| "Invalid media name")?;
                let answer = self
                    .with_store(move |store| {
                        // Only what this note shows, not whatever a peer can name.
                        if !cited(store, &id)?.contains(&hash) {
                            return Ok(Vec::new());
                        }
                        Ok(store
                            .read_media(&hash)
                            .map(|bytes| message(MEDIA, &bytes))
                            .into_iter()
                            .collect())
                    })
                    .await?;
                Ok(Some((Changes::default(), answer)))
            }
            MEDIA => {
                let bytes = payload.to_vec();
                let changes = self
                    .with_store(move |store| {
                        let mut changes = Changes::default();
                        let hash = super::media::hash(&bytes);
                        if store.media_path(&hash).is_none() && cited(store, &id)?.contains(&hash) {
                            store.put_media(&bytes)?;
                            changes.changed.push(hash);
                            changes.wake_remote = store.remote;
                        }
                        Ok(changes)
                    })
                    .await?;
                Ok(Some((changes, Vec::new())))
            }
            _ => Ok(None),
        }
    }

    pub(super) async fn state_message(&self, node_id: &str) -> Result<Vec<u8>, String> {
        let id = node_id.to_owned();
        self.with_store(move |store| Ok(document_message(&document::bytes(store.doc(&id)?), None)))
            .await
    }
}
