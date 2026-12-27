use super::{document, document::Canvas, Changes, RepositoryEngine, RepositoryOperation, Store};
use base64::{engine::general_purpose::STANDARD, Engine as _};

const LEGACY_DOCUMENT: u8 = 1;
// 2 is presence, handled by the webview, and 3 a piece of a larger message.
// Releases without version 1 ignore every message below, so none of it can reach a legacy document.
const DOCUMENT: u8 = 4;
const MEDIA_REQUEST: u8 = 5;
const MEDIA: u8 = 6;
/// A complete version 1 document rather than an edit.
const WHOLE_DOCUMENT: u8 = 7;

fn message(tag: u8, payload: &[u8]) -> Vec<u8> {
    [&[tag], payload].concat()
}

pub(crate) fn document_message(update: &[u8], whole: bool) -> Vec<u8> {
    let tag = match (document::has_canvas_header(update), whole) {
        (false, _) => LEGACY_DOCUMENT,
        (true, false) => DOCUMENT,
        (true, true) => WHOLE_DOCUMENT,
    };
    message(tag, update)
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
                let v1 = tag != LEGACY_DOCUMENT;
                let same_format = self
                    .with_store(move |store| Ok(matches!(store.doc(&id)?, Canvas::V1(_)) == v1))
                    .await?;
                // A device without version 1 keeps sending its own copy of a converted note.
                if !same_format || document::has_canvas_header(payload) != v1 {
                    return Ok(Some((Changes::default(), Vec::new())));
                }
                if tag == WHOLE_DOCUMENT {
                    let theirs = document::decode(payload)?;
                    let ours = node_id.to_owned();
                    let mergeable = self
                        .with_store(move |store| {
                            Ok(document::same_history(store.doc(&ours)?, &theirs))
                        })
                        .await?;
                    // Which of the two stays is settled by syncing.
                    if !mergeable {
                        return Ok(Some((Changes::default(), Vec::new())));
                    }
                }
                let (_, changes) = self
                    .operate(RepositoryOperation::UpdateDocument {
                        node_id: node_id.into(),
                        update_base64: STANDARD.encode(payload),
                        origin: "peer".into(),
                        generation: None,
                        source_session: None,
                    })
                    .await?;
                let cited = match v1 {
                    true => document::media_references(payload)?,
                    false => Vec::new(),
                };
                let requests = self
                    .with_store(move |store| Ok(request_missing(store, cited)))
                    .await?;
                Ok(Some((changes, requests)))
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
        self.with_store(move |store| Ok(document_message(&document::bytes(store.doc(&id)?), true)))
            .await
    }
}
