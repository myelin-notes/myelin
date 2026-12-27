use super::{
    document,
    store::{atomic_write, file_name, ORIGINALS},
    FileWrite, Store,
};
use crate::repository_bootstrap::reject_symlink;
use crate::repository_metadata::Node;
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::{
    collections::{HashMap, HashSet},
    fs,
    path::Path,
};

const SCAN_INTERVAL_MS: u64 = 24 * 60 * 60 * 1000;
// Current versions restore media they still need, but older ones cannot, so this gives them time to
// update and catches anything that only looks unused for a while.
const UNUSED_FOR_MS: u64 = 30 * 24 * 60 * 60 * 1000;
const PROGRESS_FILE: &str = ".native-media-unused.json";

#[derive(Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Progress {
    scanned_at: u64,
    first_unused_at: HashMap<String, u64>,
}

fn load_progress(root: &Path) -> Progress {
    fs::read(root.join(PROGRESS_FILE))
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default()
}

fn save_progress(root: &Path, progress: &Progress) -> Result<(), String> {
    atomic_write(
        &root.join(PROGRESS_FILE),
        &serde_json::to_vec(progress).map_err(|error| error.to_string())?,
    )
}

/// Forgets how long `hash` has been unused. Writes only if a scan had found it so.
pub(super) fn restart_clock(root: &Path, hash: &str) -> Result<(), String> {
    let mut progress = load_progress(root);
    if progress.first_unused_at.remove(hash).is_some() {
        save_progress(root, &progress)?;
    }
    Ok(())
}

// Reads stored files rather than the manifest, so a document whose metadata was quarantined still
// protects its media.
fn referenced(state: &Store) -> Result<HashSet<String>, String> {
    let root = &state.root;
    let mut paths = Vec::new();
    let mut list = |directory: &Path, extension: &str| -> Result<(), String> {
        reject_symlink(directory)?;
        for entry in fs::read_dir(directory).map_err(|error| error.to_string())? {
            let path = entry.map_err(|error| error.to_string())?.path();
            if path.extension().is_some_and(|kind| kind == extension) {
                paths.push(path);
            }
        }
        Ok(())
    };
    list(&root.join("files"), "myelin")?;
    let originals = root.join(ORIGINALS);
    if originals.exists() {
        list(&originals, "myelin")?;
    }
    let updates = root.join(".native-updates");
    if updates.exists() {
        reject_symlink(&updates)?;
        for entry in fs::read_dir(&updates).map_err(|error| error.to_string())? {
            list(&entry.map_err(|error| error.to_string())?.path(), "update")?;
        }
    }
    let mut referenced: HashSet<String> = state.open_media.values().flatten().cloned().collect();
    for path in paths {
        reject_symlink(&path)?;
        let bytes = fs::read(&path).map_err(|error| error.to_string())?;
        if !bytes.is_empty() {
            referenced.extend(document::media_references(&bytes)?);
        }
    }
    Ok(referenced)
}

/// Finishes applying another device's removal of `removed`, whose nodes are already gone. That device
/// only saw what had been synced, so anything a document here still points at, or an open note could
/// bring back, is kept and published again. Returns whether anything was. A failed scan keeps everything: an unneeded file is cheap and
/// a lost one is not.
pub(super) fn settle_removed(state: &mut Store, removed: Vec<Node>) -> Result<bool, String> {
    if removed.is_empty() {
        return Ok(false);
    }
    let referenced = referenced(state).ok();
    let mut files = Vec::new();
    let mut restored = false;
    for node in removed {
        let hash = node.id.clone();
        let name = file_name(&node)?;
        let needed = referenced.as_ref().is_none_or(|set| set.contains(&hash));
        if needed && state.root.join("files").join(&name).exists() {
            state.manifest.nodes.insert(hash.clone(), node);
            state.queue("upsert-manifest-node", Some(&hash), json!({}));
            state.queue("push-note", Some(&hash), json!({"baseFileRevision": null}));
            restored = true;
        } else {
            files.push(FileWrite { name, bytes: None });
        }
    }
    state.commit(files)?;
    Ok(restored)
}

/// Removes media that no document or open note has pointed at for `UNUSED_FOR_MS` and returns how many. Waits until
/// this device has synced and has nothing pending or skipped, because only then does it hold every
/// document, and removes nothing if any document cannot be read. Timing is per device, so it causes no sync traffic.
pub(super) fn clean(state: &mut Store, now: u64) -> Result<usize, String> {
    if state.recovery_error.is_some()
        || !state.outbox.is_empty()
        || !state.sync.skipped.is_empty()
        || (state.remote && state.sync.last_remote_sync_at.is_none())
    {
        return Ok(0);
    }
    let saved = load_progress(&state.root);
    if now.saturating_sub(saved.scanned_at) < SCAN_INTERVAL_MS {
        return Ok(0);
    }
    let referenced = referenced(state)?;
    let unused: Vec<Node> = state
        .manifest
        .nodes
        .values()
        .filter(|node| node.is_media() && !referenced.contains(&node.id))
        .cloned()
        .collect();
    let mut progress = Progress {
        scanned_at: now,
        first_unused_at: HashMap::new(),
    };
    let mut files = Vec::new();
    for node in unused {
        let hash = node.id.as_str();
        let first = saved.first_unused_at.get(hash).copied().unwrap_or(now);
        if now.saturating_sub(first) < UNUSED_FOR_MS {
            progress.first_unused_at.insert(hash.to_owned(), first);
            continue;
        }
        state.transaction_active = true;
        state.manifest.nodes.remove(hash);
        state.queue(
            "delete-manifest-node",
            Some(hash),
            json!({"deletedFileIds": [hash]}),
        );
        files.push(FileWrite {
            name: file_name(&node)?,
            bytes: None,
        });
    }
    let removed = files.len();
    if removed > 0 {
        state.commit(files)?;
    }
    save_progress(&state.root, &progress)?;
    Ok(removed)
}
