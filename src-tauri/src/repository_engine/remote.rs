use super::{
    conversion::{self, Conversion},
    document::{self, Canvas},
    media, media_cleanup,
    store::{file_name, now, FileWrite, Store, SyncState},
    telemetry, Changes, RepositoryEngine, RepositoryManager,
};
use crate::repository_metadata::{self as metadata, Manifest, Node};
use crate::{
    github_push::{GitPushFile, GitPushRequest},
    repository_bootstrap::download::{
        self, endpoint, find_drive, require_success, CachedFile, DriveEntry, RemoteClient,
        RemoteEndpoints, RepositorySource,
    },
};
use base64::{engine::general_purpose::STANDARD, Engine as _};
use myelin_core::doc::Relation;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    borrow::Cow,
    collections::{BTreeMap, HashMap, HashSet},
    path::{Path, PathBuf},
    sync::{atomic::Ordering, Arc},
};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_http::reqwest::Method;
use yrs::{updates::decoder::Decode, StateVector};

#[derive(Clone)]
struct Snapshot {
    manifest: Manifest,
    records: HashMap<String, Vec<u8>>,
    corrupt: Vec<String>,
    marker: bool,
    files: HashMap<String, SnapshotFile>,
    sync: SyncState,
}

#[derive(Clone)]
enum SnapshotFile {
    Cached(PathBuf),
    Loaded(Vec<u8>),
}

impl SnapshotFile {
    fn read(&self) -> Result<Cow<'_, [u8]>, String> {
        match self {
            Self::Cached(path) => std::fs::read(path)
                .map(Cow::Owned)
                .map_err(|error| error.to_string()),
            Self::Loaded(bytes) => Ok(Cow::Borrowed(bytes)),
        }
    }

    fn len(&self) -> u64 {
        match self {
            Self::Cached(path) => std::fs::metadata(path).map_or(0, |file| file.len()),
            Self::Loaded(bytes) => bytes.len() as u64,
        }
    }
}

#[derive(Deserialize, Serialize)]
struct DriveUpload {
    marker: String,
    revision: Option<String>,
    content_revision: String,
}

struct Captured {
    snapshot: Snapshot,
    operations: Vec<Value>,
    /// Why each note left out of this sync could not take part, by ID.
    skipped: BTreeMap<String, String>,
    retry_skipped: bool,
    /// Where this device keeps its files.
    media: std::path::PathBuf,
    conversion: Option<Arc<Conversion>>,
    /// Notes that this cycle converts, with whatever was pending for them.
    converted: HashSet<String>,
    /// Pending edits to notes that another device has converted or replaced. They become notes of
    /// their own.
    late: Vec<Value>,
    /// What the remote had of each note that a restore here takes the place of, unless this device
    /// had seen it.
    overwritten: Vec<(String, Vec<u8>)>,
    /// Pending edits that the published note already holds, from an interrupted conversion.
    folded: Vec<Value>,
    /// The state of each version 1 document this cycle makes out of a note with a pending edit.
    converting: HashMap<String, String>,
    /// Canvases that could not be converted, with the reason, by ID.
    unconverted: BTreeMap<String, String>,
    /// Media to compare with the remote's own copy, whatever the cache holds.
    refetch: HashSet<String>,
}
struct Plan {
    snapshot: Snapshot,
    additions: HashMap<String, SnapshotFile>,
    deletions: Vec<String>,
}

impl Snapshot {
    fn read(root: &Path) -> Result<Self, String> {
        let loaded = metadata::load(root)?;
        let manifest = loaded.manifest;
        let mut files = HashMap::new();
        let mut revisions = HashMap::new();
        let mut file_ids = HashMap::new();
        let head = match std::fs::read_to_string(root.join(".remote-revision")) {
            Ok(head) => Some(head),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => None,
            Err(error) => return Err(error.to_string()),
        };
        let drive: HashMap<String, DriveEntry> =
            match std::fs::read(root.join(".remote-drive.json")) {
                Ok(bytes) => serde_json::from_slice(&bytes)
                    .map_err(|_| "Unreadable Google Drive revisions")?,
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => HashMap::new(),
                Err(error) => return Err(error.to_string()),
            };
        let github_revisions: HashMap<String, String> =
            match std::fs::read(root.join(".remote-file-revisions.json")) {
                Ok(bytes) => serde_json::from_slice(&bytes)
                    .map_err(|_| "Unreadable GitHub file revisions")?,
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => HashMap::new(),
                Err(error) => return Err(error.to_string()),
            };
        for (id, node) in &manifest.nodes {
            if !node.is_file() {
                continue;
            }
            let name = file_name(node)?;
            let path = root.join("files").join(&name);
            // The download leaves out media the remote has lost.
            if node.is_media() && !path.exists() {
                continue;
            }
            let file = SnapshotFile::Cached(path);
            let revision = if head.is_some() {
                Some(match github_revisions.get(&name) {
                    Some(revision) => revision.clone(),
                    None => blob_sha(&file.read()?)?,
                })
            } else {
                drive
                    .get(&name)
                    .and_then(|entry| entry.head_revision_id.clone())
            };
            if let Some(entry) = drive.get(&name) {
                file_ids.insert(id.clone(), entry.id.clone());
            }
            files.insert(id.clone(), file);
            revisions.insert(id.clone(), revision);
        }
        let drive_head = drive
            .get(metadata::SETTINGS)
            .and_then(|entry| entry.head_revision_id.clone());
        Ok(Self {
            manifest,
            records: loaded.records,
            corrupt: loaded.corrupt,
            marker: std::fs::read(root.join("manifest.json"))
                .is_ok_and(|bytes| metadata::is_marker(&bytes)),
            files,
            sync: SyncState {
                unconverted: BTreeMap::new(),
                incomplete: Default::default(),
                last_remote_sync_at: None,
                head_revision: head.or(drive_head),
                file_revisions: revisions,
                basis_id: None,
                file_ids,
                document_generations: HashMap::new(),
                skipped: BTreeMap::new(),
                sidecars: true,
                metadata_entries: drive
                    .into_iter()
                    .filter_map(|(name, entry)| {
                        if name == metadata::SETTINGS || name == "manifest.json" {
                            Some((name, entry))
                        } else if name.ends_with(metadata::SUFFIX) {
                            Some((format!("files/{name}"), entry))
                        } else {
                            None
                        }
                    })
                    .collect(),
                link_index_version: 0,
            },
        })
    }

    fn cached_files(&self, cache: &Path) -> Result<HashMap<String, CachedFile>, String> {
        let Some(basis_id) = &self.sync.basis_id else {
            return Ok(HashMap::new());
        };
        let root = cache.join(basis_id);
        let mut files = HashMap::new();
        for (id, node) in &self.manifest.nodes {
            if !node.is_file() {
                continue;
            }
            if let Some(revision) = self
                .sync
                .file_revisions
                .get(id)
                .and_then(Option::as_ref)
                .filter(|revision| !revision.is_empty())
            {
                let name = file_name(node)?;
                files.insert(
                    name.clone(),
                    CachedFile {
                        path: root.join("files").join(name),
                        revision: revision.clone(),
                        drive_id: self.sync.file_ids.get(id).cloned(),
                    },
                );
            }
        }
        for (path, bytes) in &self.records {
            let entry = self.sync.metadata_entries.get(path);
            let revision = if self
                .sync
                .head_revision
                .as_ref()
                .is_some_and(|head| git2::Oid::from_str(head).is_ok())
            {
                Some(blob_sha(bytes)?)
            } else {
                entry.and_then(|entry| entry.head_revision_id.clone())
            };
            if let Some(revision) = revision {
                files.insert(
                    path.clone(),
                    CachedFile {
                        path: root.join(path),
                        revision,
                        drive_id: entry.map(|entry| entry.id.clone()),
                    },
                );
            }
        }
        if self.sync.sidecars {
            files.insert(
                "manifest.json".into(),
                CachedFile {
                    path: root.join("manifest.json"),
                    revision: blob_sha(metadata::MARKER)?,
                    drive_id: None,
                },
            );
        }
        Ok(files)
    }

    fn save_basis(
        &mut self,
        cache: &Path,
        cached: &HashMap<String, CachedFile>,
    ) -> Result<(), String> {
        let id = uuid::Uuid::new_v4().to_string();
        let root = cache.join(&id);
        std::fs::create_dir_all(root.join("files")).map_err(|error| error.to_string())?;
        for (id, bytes) in &self.files {
            let Some(node) = self.manifest.file(id) else {
                continue;
            };
            let name = file_name(node)?;
            let destination = root.join("files").join(&name);
            let linked = self
                .sync
                .file_revisions
                .get(id)
                .and_then(Option::as_deref)
                .is_some_and(|revision| {
                    cached.get(&name).is_some_and(|file| {
                        file.link(
                            &destination,
                            revision,
                            self.sync.file_ids.get(id).map(String::as_str),
                        )
                    })
                });
            if !linked {
                let linked = match bytes {
                    SnapshotFile::Cached(path) => std::fs::hard_link(path, &destination).is_ok(),
                    SnapshotFile::Loaded(_) => false,
                };
                if !linked {
                    super::store::atomic_write(&destination, &bytes.read()?)?;
                }
            }
        }
        crate::repository_bootstrap::sync_directory(&root.join("files"))?;
        for (path, bytes) in &self.records {
            let entry = self.sync.metadata_entries.get(path);
            let revision = match entry {
                Some(entry) => entry.head_revision_id.clone(),
                None => Some(blob_sha(bytes)?),
            };
            let destination = root.join(path);
            let linked = revision.as_deref().is_some_and(|revision| {
                cached.get(path).is_some_and(|file| {
                    file.link(&destination, revision, entry.map(|entry| entry.id.as_str()))
                })
            });
            if !linked {
                super::store::atomic_write(&destination, bytes)?;
            }
        }
        super::store::atomic_write(&root.join("manifest.json"), metadata::MARKER)?;
        self.sync.basis_id = Some(id);
        super::store::atomic_write(
            &root.join("sync.json"),
            &serde_json::to_vec(&self.sync).map_err(|error| error.to_string())?,
        )?;
        crate::repository_bootstrap::sync_directory(cache)
    }

    fn read_basis(cache: &Path, sync: &SyncState) -> Result<Option<Self>, String> {
        let Some(id) = &sync.basis_id else {
            return Ok(None);
        };
        if !crate::repository_bootstrap::valid_component(id) {
            return Err("Invalid native remote basis".into());
        }
        let root = cache.join(id);
        if !root.join("manifest.json").exists() {
            return Ok(None);
        }
        let loaded = metadata::load(&root)?;
        if !loaded.corrupt.is_empty() {
            return Ok(None);
        }
        let manifest = loaded.manifest;
        let saved = match std::fs::read(root.join("sync.json")) {
            Ok(bytes) => bytes,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
            Err(error) => return Err(error.to_string()),
        };
        let saved: SyncState =
            serde_json::from_slice(&saved).map_err(|_| "Invalid native remote basis")?;
        if saved.basis_id.as_ref() != Some(id) {
            return Err("Invalid native remote basis".into());
        }
        if saved.head_revision != sync.head_revision {
            return Ok(None);
        }
        let mut files = HashMap::new();
        for (id, node) in &manifest.nodes {
            if node.is_file() {
                let path = root.join("files").join(file_name(node)?);
                match std::fs::metadata(&path) {
                    Ok(_) => {}
                    // Lacking on the remote when this was saved, rather than lost from the cache.
                    Err(error)
                        if error.kind() == std::io::ErrorKind::NotFound
                            && node.is_media()
                            && !saved.file_revisions.contains_key(id) =>
                    {
                        continue
                    }
                    Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
                    Err(error) => return Err(error.to_string()),
                };
                files.insert(id.clone(), SnapshotFile::Cached(path));
            }
        }
        Ok(Some(Self {
            manifest,
            records: loaded.records,
            corrupt: loaded.corrupt,
            marker: true,
            files,
            sync: saved,
        }))
    }
}

fn blob_sha(bytes: &[u8]) -> Result<String, String> {
    git2::Oid::hash_object(git2::ObjectType::Blob, bytes)
        .map(|oid| oid.to_string())
        .map_err(|_| "GitHub blob revision unavailable".into())
}

fn inline_media<'a>(store: &Store, snapshot: &Snapshot, document: &'a [u8]) -> Cow<'a, [u8]> {
    media::inline(document, |hash| match snapshot.files.get(hash) {
        Some(file) => file.read().ok().map(Cow::into_owned),
        None => store.read_media(hash),
    })
}

// Clears a tombstone from a device that removed this media after finding it unused: that device only
// saw what had been synced. Recording the revision lets every other device accept the restore.
fn restore_media_node(manifest: &mut Manifest, hash: &str, node: Node) {
    manifest.restore(hash, node);
}

fn capture(store: &mut Store, conversion: Option<Arc<Conversion>>) -> Result<Captured, String> {
    if let Some(error) = &store.recovery_error {
        return Err(error.clone());
    }
    let mut files = HashMap::new();
    let mut skipped = BTreeMap::new();
    let mut damaged = HashSet::new();
    for op in &store.outbox {
        if op["kind"] != "push-note" {
            continue;
        }
        let id = op["nodeId"]
            .as_str()
            .ok_or("Invalid queued repository file")?;
        let Some(node) = store.manifest.file(id) else {
            continue;
        };
        match store.read_file(node) {
            Ok(bytes) if node.is_media() && media::hash(&bytes) != id => {
                damaged.insert(id.to_owned());
            }
            Ok(bytes) => {
                // Version 1 documents only name their media. Another device may have removed it as
                // unused, in which case this one puts it back.
                if document::has_canvas_header(&bytes) {
                    for hash in document::media_references(&bytes).unwrap_or_default() {
                        if let Some(path) = store.media_path(&hash) {
                            files.entry(hash).or_insert(SnapshotFile::Cached(path));
                        }
                    }
                }
                files.insert(id.into(), SnapshotFile::Loaded(bytes));
            }
            Err(error) if node.is_canvas() => {
                skipped.insert(id.to_owned(), error);
            }
            Err(error) => return Err(error),
        }
    }
    // Its name would promise other bytes. Putting the media again queues it again.
    store
        .outbox
        .retain(|op| !(op["nodeId"].as_str()).is_some_and(|id| damaged.contains(id)));
    for id in &damaged {
        store.want_media(id);
    }
    let mut operations = store.outbox.clone();
    leave_out(&mut operations, &skipped);
    let pending_media = operations.iter().filter_map(|op| {
        let id = op["nodeId"].as_str()?;
        let node = store.manifest.file(id)?;
        (op["kind"] == "push-note" && node.is_media()).then(|| id.to_owned())
    });
    let wanted = store.repair_media.iter().filter(|(_, wanted)| **wanted);
    let refetch = pending_media
        .chain(wanted.map(|(id, _)| id.clone()))
        .collect();
    let retry_skipped = std::mem::take(&mut store.retry_skipped) && !store.sync.skipped.is_empty();
    Ok(Captured {
        snapshot: Snapshot {
            manifest: store.manifest.clone(),
            records: store.metadata_records(),
            corrupt: Vec::new(),
            marker: true,
            files,
            sync: store.sync.clone(),
        },
        operations,
        skipped,
        retry_skipped,
        media: store.root.join("files"),
        conversion,
        converted: HashSet::new(),
        late: Vec::new(),
        overwritten: Vec::new(),
        folded: Vec::new(),
        converting: HashMap::new(),
        unconverted: store.sync.unconverted.clone(),
        refetch,
    })
}

/// A skipped note's operations stay in the outbox, so it never counts as synced.
fn leave_out(operations: &mut Vec<Value>, skipped: &BTreeMap<String, String>) {
    operations.retain(|op| {
        !op["nodeId"]
            .as_str()
            .is_some_and(|id| skipped.contains_key(id))
    });
}

fn replay(manifest: &mut Manifest, local: &Manifest, operations: &[Value]) -> Result<(), String> {
    for op in operations {
        let id = op["nodeId"].as_str().unwrap_or("");
        match op["kind"].as_str() {
            Some("upsert-manifest-node" | "push-note") => {
                if local.node(id).is_none()
                    || manifest
                        .deleted_nodes
                        .get(id)
                        .is_some_and(|deletion| local.restored_nodes.get(id) != Some(deletion))
                {
                    continue;
                }
                manifest.deleted_nodes.remove(id);
                if let Some(restored) = local.restored_nodes.get(id) {
                    manifest.restored_nodes.insert(id.into(), restored.clone());
                }
                let mut pending = vec![id.to_owned()];
                let mut visited = HashSet::new();
                while let Some(id) = pending.pop() {
                    if !visited.insert(id.clone()) {
                        return Err("Repository folder ancestry contains a cycle".into());
                    }
                    let Some(node) = local.node(&id).filter(|_| !manifest.is_deleted(&id)) else {
                        continue;
                    };
                    let mut node = node.clone();
                    // Another device converted the note: its file no longer has the old format.
                    if let Some(theirs) = manifest.node(&id) {
                        if conversion::is_legacy(&node) && theirs.is_canvas() {
                            node.file_type = theirs.file_type.clone();
                            node.system = theirs.system.clone();
                        }
                    }
                    if let Some(parent) = node.parent_id.clone() {
                        if manifest.node(&parent).is_none() {
                            if local.node(&parent).is_none() || manifest.is_deleted(&parent) {
                                node.parent_id = None;
                            } else {
                                pending.push(parent);
                            }
                        }
                    }
                    manifest.nodes.insert(id.clone(), node);
                    match local.links_by_source.get(&id) {
                        None => manifest.remove_links(&id),
                        Some(links) => {
                            manifest.links_by_source.insert(id.clone(), links.clone());
                        }
                    }
                }
            }
            Some("delete-manifest-node") => {
                let mut removed = HashSet::from([id.to_owned()]);
                loop {
                    let before = removed.len();
                    for (id, node) in &manifest.nodes {
                        if node
                            .parent_id
                            .as_deref()
                            .is_some_and(|parent| removed.contains(parent))
                        {
                            removed.insert(id.clone());
                        }
                    }
                    if before == removed.len() {
                        break;
                    }
                }
                let revision = op["queueRevision"]
                    .as_str()
                    .ok_or("Invalid cached repository operation")?;
                for id in removed {
                    manifest.deleted_nodes.insert(id.clone(), revision.into());
                    manifest.nodes.remove(&id);
                    manifest.remove_links(&id);
                }
            }
            Some("sync-custom-colors") => manifest.colors = local.colors.clone(),
            Some("sync-tag-registry") => manifest.tag_registry = local.tag_registry.clone(),
            Some("sync-pen-presets") => manifest.pen_presets = local.pen_presets.clone(),
            Some("sync-flag-types") => manifest.flag_types = local.flag_types.clone(),
            Some("sync-live-secret") => manifest.live_secret = local.live_secret.clone(),
            _ => return Err("Invalid cached repository operation".into()),
        }
    }
    Ok(())
}

struct MergedCanvas {
    bytes: Vec<u8>,
    links: Vec<Value>,
}

// Before anything is replayed on the remote's metadata, so that a note which cannot be merged leaves
// no trace there.
fn merge_canvases(
    captured: &mut Captured,
    remote: &Snapshot,
) -> Result<HashMap<String, MergedCanvas>, String> {
    let mut merged = HashMap::new();
    captured.overwritten.clear();
    for op in &captured.operations {
        let id = op["nodeId"].as_str().unwrap_or("");
        let node = captured.snapshot.manifest.file(id);
        let Some(file) = captured.snapshot.files.get(id) else {
            continue;
        };
        if op["kind"] != "push-note" || !node.is_some_and(Node::is_canvas) {
            continue;
        }
        let local = file.read()?;
        let old = remote
            .files
            .get(id)
            .map(SnapshotFile::read)
            .transpose()?
            .unwrap_or_default();
        if document::has_canvas_header(&old) && !document::has_canvas_header(&local) {
            if holds_edit(op, &old) {
                captured.folded.push(op.clone());
                continue;
            }
            // A file that cannot be read holds no late edit, and no conversion gets further with it.
            if let Err(error) = document::decode(&local) {
                captured.skipped.insert(id.to_owned(), error);
                continue;
            }
            if captured.conversion.is_some() {
                captured.late.push(op.clone());
                continue;
            }
        }
        // A restored version 1 document says itself what it replaces, except a file beyond reading.
        let replace = op["replaceFile"] == true
            && !(document::has_canvas_header(&local) && document::load_v1(&old).is_ok());
        let result = if !replace {
            document::merge(&old, &local)
        } else if document::has_canvas_header(&old) && !document::has_canvas_header(&local) {
            Err(document::FORMAT_MISMATCH.into())
        } else {
            document::decode(&local).map(|canvas| (canvas, document::has_canvas_header(&old)))
        };
        match result {
            Ok((canvas, replaced)) => {
                let sync = &captured.snapshot.sync;
                let seen = !sync.skipped.contains_key(id)
                    && sync.file_revisions.get(id) == remote.sync.file_revisions.get(id);
                if replaced && !seen {
                    captured.overwritten.push((id.to_owned(), old.to_vec()));
                }
                let canvas = MergedCanvas {
                    links: document::links(&canvas),
                    bytes: if replace {
                        local.into_owned()
                    } else {
                        document::bytes(&canvas)
                    },
                };
                merged.insert(id.to_owned(), canvas);
            }
            Err(error) if error == document::OTHER_HISTORY => captured.late.push(op.clone()),
            // A restore keeps what it replaced as a version, even when that was damaged.
            Err(_) if old.is_empty() && node.is_some_and(|node| node.system.is_some()) => {
                let canvas = MergedCanvas {
                    bytes: local.into_owned(),
                    links: Vec::new(),
                };
                merged.insert(id.to_owned(), canvas);
            }
            Err(error) => {
                captured.skipped.insert(id.to_owned(), error);
            }
        }
    }
    leave_out(&mut captured.operations, &captured.skipped);
    captured
        .operations
        .retain(|op| !captured.late.contains(op) && !captured.folded.contains(op));
    Ok(merged)
}

/// Whether `published` grew out of the version 1 document this device made with the edit that `op`
/// still queues. A later edit gives the operation a new revision.
fn holds_edit(op: &Value, published: &[u8]) -> bool {
    let converted = &op["converted"];
    if converted["revision"] != op["queueRevision"] {
        return false;
    }
    let state = |bytes: Vec<u8>| StateVector::decode_v1(&bytes).ok();
    let ours = converted["state"]
        .as_str()
        .and_then(|encoded| STANDARD.decode(encoded).ok())
        .and_then(state);
    let theirs = document::decode(published)
        .ok()
        .and_then(|canvas| state(document::vector(&canvas)));
    let (Some(ours), Some(theirs)) = (ours, theirs) else {
        return false;
    };
    // Every document has client 0, so it says nothing about where one came from.
    let mut written = (ours.iter())
        .filter(|(client, _)| client.get() != 0)
        .peekable();
    written.peek().is_some() && written.all(|(client, clock)| theirs.get(client) >= *clock)
}

/// Notes on each queued edit what it is converted into, before that is uploaded, so that a retry
/// does not take an edit the remote has for one that came too late.
fn record_conversions(store: &mut Store, captured: &Captured) -> Result<(), String> {
    for op in &mut store.outbox {
        let state = op["nodeId"]
            .as_str()
            .and_then(|id| captured.converting.get(id));
        let Some(state) = state else {
            continue;
        };
        let taken = captured
            .operations
            .iter()
            .any(|old| old["queueRevision"] == op["queueRevision"]);
        if op["kind"] == "push-note" && taken {
            op["converted"] = json!({"revision": op["queueRevision"], "state": state});
        }
    }
    store.commit(Vec::new())
}

/// Adds the media `canvas` refers to that only this device has.
fn add_media(
    captured: &Captured,
    remote: &mut Snapshot,
    additions: &mut HashMap<String, Vec<u8>>,
    canvas: &[u8],
) -> Result<(), String> {
    for hash in document::media_references(canvas).unwrap_or_default() {
        let Some(file) = captured.snapshot.files.get(&hash) else {
            continue;
        };
        if remote.manifest.node(&hash).is_none() {
            let bytes = file.read()?.into_owned();
            if media::hash(&bytes) != hash {
                continue;
            }
            publish_media(remote, additions, hash, bytes)?;
        }
    }
    Ok(())
}

fn publish_media(
    remote: &mut Snapshot,
    additions: &mut HashMap<String, Vec<u8>>,
    hash: String,
    bytes: Vec<u8>,
) -> Result<(), String> {
    if remote.manifest.node(&hash).is_none() {
        let media_node = media::node(&hash, bytes.len());
        additions.insert(format!("files/{}", file_name(&media_node)?), bytes.clone());
        restore_media_node(&mut remote.manifest, &hash, media_node);
        remote.files.insert(hash, SnapshotFile::Loaded(bytes));
    }
    Ok(())
}

fn recover_late_edits(
    captured: &Captured,
    remote: &mut Snapshot,
    additions: &mut HashMap<String, Vec<u8>>,
) -> Result<(), String> {
    for op in &captured.late {
        let source = op["nodeId"].as_str().ok_or("Invalid cached note ID")?;
        let revision = op["queueRevision"]
            .as_str()
            .ok_or("Missing queued revision")?;
        let mut node = captured.snapshot.manifest.nodes[source].clone();
        node.id = format!("conflict-{revision}");
        node.name = format!("{} (Recovered edits)", node.name);
        // An interrupted run delivered this edit, and its note may have changed or gone since.
        let delivered = remote.manifest.is_deleted(&node.id)
            || (remote.manifest.node(&node.id)).is_some_and(|node| !conversion::is_legacy(node));
        if delivered {
            continue;
        }
        let parent = node.parent_id.as_deref();
        if parent.is_some_and(|parent| remote.manifest.node(parent).is_none()) {
            node.parent_id = None;
        }
        let bytes = captured.snapshot.files[source].read()?.into_owned();
        add_media(captured, remote, additions, &bytes)?;
        if node.system.is_none() {
            let links = document::links(&document::decode(&bytes)?);
            remote.manifest.set_links(&node.id, links);
        }
        additions.insert(format!("files/{}", file_name(&node)?), bytes.clone());
        remote
            .files
            .insert(node.id.clone(), SnapshotFile::Loaded(bytes));
        remote.manifest.nodes.insert(node.id.clone(), node);
    }
    Ok(())
}

/// Converts every canvas `remote` still has in the old format, which is what gets published next.
/// Only the first device to publish does: the others then find no such canvas any more.
/// Returns what that adds to the upload, as files in `stage`.
fn convert_snapshot(
    captured: &mut Captured,
    remote: &mut Snapshot,
    additions: &mut HashMap<String, Vec<u8>>,
    stage: &Path,
) -> Result<HashMap<String, SnapshotFile>, String> {
    let mut staged = HashMap::new();
    let Some(run) = captured.conversion.clone() else {
        return Ok(staged);
    };
    conversion::keep_crashed(&mut captured.unconverted);
    let ids: Vec<String> = (remote.manifest.nodes.iter())
        .filter(|(id, node)| conversion::is_legacy(node) && !captured.unconverted.contains_key(*id))
        .map(|(id, _)| id.clone())
        .collect();
    let root = (captured
        .media
        .parent()
        .ok_or("Invalid repository storage path")?)
    .to_owned();
    std::fs::create_dir_all(stage).map_err(|error| error.to_string())?;
    for (done, id) in ids.iter().enumerate() {
        run.start(&root, id, done, ids.len())?;
        let mut added = HashMap::new();
        let result = convert_note(captured, remote, &mut added, id)
            .and_then(|()| stage_files(stage, remote, additions, &mut staged, added));
        run.unmark();
        result?;
    }
    run.step(ids.len(), ids.len())?;
    Ok(staged)
}

/// Moves what a note added out of memory, which then holds one note's files at a time.
fn stage_files(
    stage: &Path,
    remote: &mut Snapshot,
    additions: &mut HashMap<String, Vec<u8>>,
    staged: &mut HashMap<String, SnapshotFile>,
    added: HashMap<String, Vec<u8>>,
) -> Result<(), String> {
    for (path, bytes) in added {
        let (name, id) = (path.strip_prefix("files/"))
            .and_then(|name| Some((name, name.rsplit_once('.')?.0)))
            .ok_or("Invalid repository upload path")?;
        let file = stage.join(name);
        super::store::atomic_write(&file, &bytes)?;
        additions.remove(&path);
        remote
            .files
            .insert(id.into(), SnapshotFile::Cached(file.clone()));
        staged.insert(path, SnapshotFile::Cached(file));
    }
    Ok(())
}

fn convert_note(
    captured: &mut Captured,
    remote: &mut Snapshot,
    additions: &mut HashMap<String, Vec<u8>>,
    id: &str,
) -> Result<(), String> {
    let base = (remote.files.get(id)).map(SnapshotFile::read).transpose()?;
    let mut node = remote.manifest.nodes[id].clone();
    let media = conversion::MediaReader(|hash: &str| {
        match remote.files.get(hash).or(captured.snapshot.files.get(hash)) {
            Some(file) => file.read().ok().map(Cow::into_owned),
            None => std::fs::read(captured.media.join(format!("{hash}.media"))).ok(),
        }
    });
    // Left by an upload that was interrupted between a file and its record.
    if (base.as_deref()).is_some_and(|bytes| document::load_v1(bytes).is_ok()) {
        let base = base.unwrap().into_owned();
        let unlisted: HashSet<String> = (document::media_references(&base)?.into_iter())
            .filter(|hash| remote.manifest.node(hash).is_none())
            .collect();
        // The interrupted run took this media out of the old document, which is still here.
        let ours = captured
            .snapshot
            .files
            .get(id)
            .filter(|_| !unlisted.is_empty());
        let inline = match ours.map(SnapshotFile::read).transpose()? {
            Some(ours) if !document::has_canvas_header(&ours) => {
                conversion::convert(Some(&ours), &[], &media)
                    .map_or_else(|_| Vec::new(), |converted| converted.media)
            }
            _ => Vec::new(),
        };
        add_media(captured, remote, additions, &base)?;
        for (hash, bytes) in inline {
            if unlisted.contains(&hash) {
                publish_media(remote, additions, hash, bytes)?;
            }
        }
        conversion::mark_converted(&mut node, &base);
        remote.manifest.nodes.insert(id.into(), node);
        return Ok(());
    }
    let converted = match conversion::convert(base.as_deref(), &[], &media) {
        Ok(converted) => converted,
        Err(reason) => {
            captured.unconverted.insert(id.into(), reason.into());
            return Ok(());
        }
    };
    for (hash, bytes) in converted.media {
        publish_media(remote, additions, hash, bytes)?;
    }
    conversion::mark_converted(&mut node, &converted.bytes);
    let canvas = document::decode(&converted.bytes)?;
    if node.system.is_none() {
        remote.manifest.set_links(id, document::links(&canvas));
    }
    if captured.operations.iter().any(|op| op["nodeId"] == id) {
        let state = STANDARD.encode(document::vector(&canvas));
        captured.converting.insert(id.into(), state);
    }
    additions.insert(format!("files/{}", file_name(&node)?), converted.bytes);
    remote.manifest.nodes.insert(id.into(), node);
    captured.converted.insert(id.into());
    Ok(())
}

fn plan(captured: &mut Captured, mut remote: Snapshot, stage: &Path) -> Result<Plan, String> {
    let mut merged = merge_canvases(captured, &remote)?;
    let previous = remote.manifest.clone();
    let previous_records = std::mem::take(&mut remote.records);
    replay(
        &mut remote.manifest,
        &captured.snapshot.manifest,
        &captured.operations,
    )?;
    let mut additions = HashMap::new();
    for op in &captured.operations {
        if op["kind"] != "push-note" {
            continue;
        }
        let source_id = op["nodeId"].as_str().ok_or("Invalid cached note ID")?;
        let mut id = source_id.to_owned();
        let Some(mut node) = captured.snapshot.manifest.file(source_id).cloned() else {
            continue;
        };
        // Media is named by content, so it comes back under its own ID, never as a recovered copy.
        if node.is_media() && remote.manifest.node(&id).is_none() {
            restore_media_node(&mut remote.manifest, &id, node.clone());
        }
        let recovered = remote.manifest.node(&id).is_none() && remote.manifest.is_deleted(&id);
        if recovered {
            id = format!(
                "conflict-{}",
                op["queueRevision"]
                    .as_str()
                    .ok_or("Missing queued revision")?
            );
            node.id = id.clone();
            node.name = format!("{} (Recovered deleted file)", node.name);
            if node
                .parent_id
                .as_deref()
                .is_some_and(|parent| remote.manifest.node(parent).is_none())
            {
                node.parent_id = None;
            }
            remote.manifest.nodes.insert(id.clone(), node.clone());
        } else if remote.manifest.node(&id).is_none() {
            continue;
        }
        let local = captured
            .snapshot
            .files
            .get(source_id)
            .ok_or("Queued repository file is missing")?
            .read()?;
        let old = remote
            .files
            .get(&id)
            .map(SnapshotFile::read)
            .transpose()?
            .unwrap_or_default()
            .into_owned();
        // Named by content, so the local bytes are right whatever the remote holds.
        let replacement = recovered || op["replaceFile"] == true || node.is_media();
        let mut new_media = Vec::new();
        let mut links = Vec::new();
        let bytes = if node.is_canvas() {
            let canvas = merged
                .remove(source_id)
                .ok_or("Queued repository file is missing")?;
            links = canvas.links;
            // A recovered copy is a new file, with nothing on the remote to merge with.
            let merged = if recovered {
                local.to_vec()
            } else {
                canvas.bytes
            };
            add_media(captured, &mut remote, &mut additions, &merged)?;
            let extracted = media::extract(&merged);
            for (hash, bytes) in &extracted.media {
                if remote.manifest.node(hash).is_none() {
                    let media_node = media::node(hash, bytes.len());
                    additions.insert(format!("files/{}", file_name(&media_node)?), bytes.to_vec());
                    new_media.push((hash.clone(), bytes.to_vec()));
                    restore_media_node(&mut remote.manifest, hash, media_node);
                }
            }
            extracted.document.into_owned()
        } else {
            let base = op.get("baseFileRevision").cloned().unwrap_or(Value::Null);
            let current = if old.is_empty() {
                Value::Null
            } else {
                json!(super::store::revision(&old))
            };
            if !replacement && base != current && old != local {
                let conflict_id = format!(
                    "conflict-{}",
                    op["queueRevision"]
                        .as_str()
                        .ok_or("Missing queued revision")?
                );
                let mut conflict = node.clone();
                conflict.id = conflict_id.clone();
                let date =
                    chrono::DateTime::from_timestamp_millis(node.modified_at.as_i64().unwrap_or(0))
                        .unwrap_or_default()
                        .with_timezone(&chrono::Local);
                let name = node.name.as_str();
                let suffix = format!(" (Conflicted copy {})", date.format("%Y%m%d%H%M"));
                conflict.name = match name
                    .rfind('.')
                    .filter(|index| *index > 0 && *index + 1 < name.len())
                {
                    Some(index) => format!("{}{suffix}{}", &name[..index], &name[index..]),
                    None => format!("{name}{suffix}"),
                };
                match previous.file(&id) {
                    Some(node) => {
                        remote.manifest.nodes.insert(id.clone(), node.clone());
                    }
                    None => {
                        remote.manifest.nodes.remove(&id);
                    }
                }
                remote
                    .manifest
                    .nodes
                    .insert(conflict_id.clone(), conflict.clone());
                additions.insert(format!("files/{}", file_name(&conflict)?), local.to_vec());
                remote
                    .files
                    .insert(conflict_id, SnapshotFile::Loaded(local.to_vec()));
                continue;
            }
            local.to_vec()
        };
        if old != bytes {
            additions.insert(format!("files/{}", file_name(&node)?), bytes.clone());
        }
        for (hash, bytes) in new_media {
            remote.files.insert(hash, SnapshotFile::Loaded(bytes));
        }
        remote
            .files
            .insert(id.clone(), SnapshotFile::Loaded(bytes.clone()));
        if node.is_canvas() && node.system.is_none() {
            if links.is_empty() {
                remote.manifest.remove_links(&id);
            } else {
                remote.manifest.links_by_source.insert(id.clone(), links);
            }
        }
    }
    for (id, bytes) in &captured.overwritten {
        let Some(node) = previous.file(id) else {
            continue;
        };
        if let Some(version) =
            super::version_history::keep_overwritten(&mut remote.manifest, node, bytes)?
        {
            additions.insert(format!("files/{}", file_name(&version)?), bytes.clone());
            remote
                .files
                .insert(version.id, SnapshotFile::Loaded(bytes.clone()));
        }
    }
    recover_late_edits(captured, &mut remote, &mut additions)?;
    let staged = convert_snapshot(captured, &mut remote, &mut additions, stage)?;
    let mut deletions = Vec::new();
    for (id, node) in &previous.nodes {
        if node.is_file() && remote.manifest.node(id).is_none() {
            // Media the remote has already lost cannot be deleted again.
            if remote.files.remove(id).is_some() || !node.is_media() {
                deletions.push(format!("files/{}", file_name(node)?));
            }
        }
    }
    let mut records = previous_records.clone();
    for id in metadata::changed_nodes(&previous, &remote.manifest) {
        records.insert(
            format!("files/{id}{}", metadata::SUFFIX),
            metadata::node_record(&remote.manifest, &id)?,
        );
    }
    records.insert(
        metadata::SETTINGS.into(),
        metadata::settings(&remote.manifest)?,
    );
    for (path, bytes) in &records {
        if previous_records.get(path) != Some(bytes) {
            additions.insert(path.clone(), bytes.clone());
        }
    }
    if !remote.marker {
        additions.insert("manifest.json".into(), metadata::MARKER.to_vec());
    }
    remote.marker = true;
    if !additions.is_empty() || !deletions.is_empty() {
        remote.manifest.generation = Some(json!(uuid::Uuid::new_v4().to_string()));
        records.insert(
            metadata::SETTINGS.into(),
            metadata::settings(&remote.manifest)?,
        );
        additions.insert(
            metadata::SETTINGS.into(),
            records[metadata::SETTINGS].clone(),
        );
    }
    remote.records = records;
    let mut additions: HashMap<_, _> = (additions.into_iter())
        .map(|(path, bytes)| (path, SnapshotFile::Loaded(bytes)))
        .collect();
    additions.extend(staged);
    Ok(Plan {
        snapshot: remote,
        additions,
        deletions,
    })
}

struct PulledCanvas {
    canvas: Canvas,
    update: Vec<u8>,
    /// The other device's document took the place of this one instead of merging into it.
    replaced: bool,
    /// This one was restored since, and the remote still has to be given it.
    ahead: bool,
    /// This one stays and nothing of the downloaded one was taken over.
    unseen: bool,
}

fn pull_canvas(
    current: &[u8],
    downloaded: &[u8],
    pending: bool,
    take_remote: bool,
    keep_local: bool,
) -> Result<PulledCanvas, String> {
    // A note without edits of its own follows the remote into another format.
    let converted = document::has_canvas_header(downloaded)
        && !document::has_canvas_header(current)
        && !pending;
    if converted {
        let canvas = document::decode(downloaded)?;
        return Ok(PulledCanvas {
            update: document::bytes(&canvas),
            canvas,
            replaced: !current.is_empty(),
            ahead: false,
            unseen: false,
        });
    }
    if current.is_empty() {
        let canvas = document::decode(downloaded)?;
        return Ok(PulledCanvas {
            update: document::bytes(&canvas),
            canvas,
            replaced: false,
            ahead: false,
            unseen: false,
        });
    }
    let mut canvas = document::decode(current)?;
    let before = document::vector(&canvas);
    let mut ahead = false;
    let mut unseen = false;
    if take_remote {
        canvas = document::decode(downloaded)?;
    } else if !keep_local {
        let theirs = document::decode(downloaded)?;
        match document::relation(&canvas, &theirs) {
            Relation::Same => {
                document::apply(&mut canvas, downloaded)?;
                // Google Drive lets one upload replace another, so the remote can lack what this
                // device sent. A pending edit is uploaded anyway, and queuing it again would
                // unmark it for `holds_edit`. Lineages do not show a missing deletion.
                let mut theirs = theirs;
                ahead = !pending
                    && matches!(theirs, Canvas::V1(_))
                    && document::apply(&mut theirs, current)?;
            }
            Relation::Newer => (ahead, unseen) = (true, true),
            _ if pending => return Err(document::OTHER_HISTORY.into()),
            _ => {
                return Ok(PulledCanvas {
                    update: document::bytes(&theirs),
                    canvas: theirs,
                    replaced: true,
                    ahead: false,
                    unseen: false,
                })
            }
        }
    } else {
        let relation =
            document::decode(downloaded).map(|theirs| document::relation(&canvas, &theirs));
        ahead = relation == Ok(Relation::Newer);
        unseen = relation != Ok(Relation::Same);
    }
    Ok(PulledCanvas {
        update: document::diff(&canvas, Some(&before))?.0,
        canvas,
        replaced: false,
        ahead,
        unseen,
    })
}

// Whatever the remote did with a skipped note, this device keeps what it has.
fn keep_skipped(store: &Store, remote: &mut Manifest, skipped: &BTreeMap<String, String>) {
    for id in skipped.keys() {
        if remote.node(id).is_some() {
            continue;
        }
        if let Some(node) = store.manifest.node(id) {
            remote.nodes.insert(id.clone(), node.clone());
            remote.deleted_nodes.remove(id);
        }
    }
}

fn publish(store: &mut Store, captured: Captured, mut plan: Plan) -> Result<Changes, String> {
    store.transaction_active = true;
    let mut skipped = captured.skipped.clone();
    store.outbox.retain(|op| {
        let mut done = (captured.operations.iter())
            .chain(&captured.late)
            .chain(&captured.folded);
        !done.any(|old| {
            old["queueRevision"] == op["queueRevision"]
                && old["kind"] == op["kind"]
                && old["nodeId"] == op["nodeId"]
        })
    });
    let mut recovered_updates = Vec::new();
    for op in store.outbox.clone() {
        let Some(id) = op["nodeId"].as_str() else {
            continue;
        };
        if op["kind"] != "push-note"
            || !plan.snapshot.manifest.is_deleted(id)
            || !store.manifest.file(id).is_some_and(|node| !node.is_media())
            || skipped.contains_key(id)
        {
            continue;
        }
        let captured_op = captured
            .operations
            .iter()
            .find(|old| old["kind"] == "push-note" && old["nodeId"] == id)
            .unwrap_or(&op);
        let recovery_id = format!(
            "conflict-{}",
            captured_op["queueRevision"]
                .as_str()
                .ok_or("Missing queued revision")?
        );
        let mut node = store.manifest.nodes[id].clone();
        let local = store.read_file(&node)?;
        let base = plan
            .snapshot
            .files
            .get(&recovery_id)
            .map(SnapshotFile::read)
            .transpose()?;
        let base_revision = base
            .as_ref()
            .map(|bytes| json!(super::store::revision(bytes)))
            .unwrap_or(Value::Null);
        let bytes = if node.is_canvas() {
            let base = base.as_deref().unwrap_or_default();
            document::bytes(&document::merge(base, &local)?.0)
        } else {
            local
        };
        node.id = recovery_id.clone();
        node.name = format!("{} (Recovered deleted file)", node.name);
        if node
            .parent_id
            .as_deref()
            .is_some_and(|parent| plan.snapshot.manifest.node(parent).is_none())
        {
            node.parent_id = None;
        }
        plan.snapshot
            .manifest
            .nodes
            .insert(recovery_id.clone(), node);
        plan.snapshot
            .files
            .insert(recovery_id.clone(), SnapshotFile::Loaded(bytes));
        store.outbox.retain(|pending| pending["nodeId"] != id);
        recovered_updates.push((recovery_id, base_revision));
    }
    replay(&mut plan.snapshot.manifest, &store.manifest, &store.outbox)?;
    keep_skipped(store, &mut plan.snapshot.manifest, &skipped);
    for op in &mut store.outbox {
        let id = op["nodeId"].as_str().unwrap_or("");
        if op["kind"] == "push-note"
            && captured
                .operations
                .iter()
                .any(|old| old["kind"] == "push-note" && old["nodeId"] == id)
        {
            if let Some(bytes) = plan.snapshot.files.get(id) {
                let bytes = bytes.read()?;
                op["baseFileRevision"] = if bytes.is_empty() {
                    Value::Null
                } else {
                    json!(super::store::revision(&bytes))
                };
            }
        }
    }
    let remaining: HashSet<String> = store
        .outbox
        .iter()
        .filter(|op| op["kind"] == "push-note")
        .filter_map(|op| op["nodeId"].as_str().map(str::to_owned))
        .collect();
    let previous = store.manifest.clone();
    let initial_import = previous.nodes.is_empty()
        && captured.operations.is_empty()
        && store.outbox.is_empty()
        && store.documents.is_empty()
        && store.sync.last_remote_sync_at.is_none()
        && !store.root.join(".native-updates").exists();
    let mut changes = Changes::default();
    let mut writes = Vec::new();
    let mut canvas_links = Vec::new();
    let mut ahead = Vec::new();
    let mut unseen = Vec::new();
    let find_media = |hash: &str| match plan.snapshot.files.get(hash) {
        Some(file) => file.read().ok().map(Cow::into_owned),
        None => store.read_media(hash),
    };
    let mut incomplete = conversion::still_incomplete(store, find_media);
    for (id, node) in &plan.snapshot.manifest.nodes {
        if !node.is_file() {
            continue;
        }
        let known_links = previous.links_by_source.get(id).cloned();
        if skipped.contains_key(id) {
            canvas_links.push((id.clone(), known_links.unwrap_or_default()));
            continue;
        }
        if previous.file(id).is_some()
            && !store.sync.skipped.contains_key(id)
            && store.sync.file_revisions.get(id) == plan.snapshot.sync.file_revisions.get(id)
            && store.sync.file_ids.get(id) == plan.snapshot.sync.file_ids.get(id)
            && !remaining.contains(id)
            && !captured.refetch.contains(id)
            && !(captured.operations.iter())
                .any(|op| op["kind"] == "push-note" && op["nodeId"] == *id)
        {
            // Links derive from the file, which is unchanged here; the remote's copy may come from
            // a device with an older extractor.
            if node.is_canvas() && node.system.is_none() {
                canvas_links.push((id.clone(), known_links.unwrap_or_default()));
            }
            continue;
        }
        if initial_import {
            let Some(downloaded) = plan.snapshot.files.get(id) else {
                continue;
            };
            if node.is_canvas() {
                let bytes = downloaded.read()?;
                // One that cannot be read is stored as it came: opening it says what is wrong.
                if node.system.is_none() {
                    let links = document::decode(&bytes).map(|doc| document::links(&doc));
                    canvas_links.push((id.clone(), links.unwrap_or_default()));
                }
                let generation = store
                    .sync
                    .document_generations
                    .entry(id.clone())
                    .or_insert_with(|| uuid::Uuid::new_v4().to_string())
                    .clone();
                let update = if node.system.is_none() {
                    inline_media(store, &plan.snapshot, &bytes).into_owned()
                } else {
                    Vec::new()
                };
                changes.documents.push(super::DocumentNotification {
                    node_id: id.clone(),
                    bytes: update,
                    source_session: None,
                    origin: "repository".into(),
                    generation,
                    lineage: None,
                    replacement: false,
                });
            }
            // A crash before the metadata journal leaves only unreferenced, retryable files.
            let destination = store.root.join("files").join(file_name(node)?);
            match downloaded {
                SnapshotFile::Cached(path) => super::store::install_download(&destination, path)?,
                SnapshotFile::Loaded(bytes) => super::store::atomic_write(&destination, bytes)?,
            }
            changes.changed.push(id.clone());
            continue;
        }
        if let (true, None, Some(SnapshotFile::Cached(path))) = (
            node.is_media(),
            previous.file(id),
            plan.snapshot.files.get(id),
        ) {
            // As above, and a library's media may not fit in memory together.
            super::store::install_download(&store.root.join("files").join(file_name(node)?), path)?;
            changes.changed.push(id.clone());
            continue;
        }
        if node.is_media() {
            let current = store.read_file(node)?;
            let theirs = (plan.snapshot.files.get(id))
                .map(SnapshotFile::read)
                .transpose()?;
            if theirs.as_deref() == Some(current.as_slice()) {
                continue;
            }
            // The name says which of the two copies is right.
            match theirs.filter(|theirs| media::hash(theirs) == *id) {
                Some(theirs) => {
                    writes.push(FileWrite {
                        name: file_name(node)?,
                        bytes: Some(STANDARD.encode(theirs)),
                    });
                    changes.changed.push(id.clone());
                    store.repair_media.remove(id);
                }
                None if media::hash(&current) == *id => ahead.push(id.clone()),
                None => {}
            }
            continue;
        }
        let current = match previous.file(id) {
            Some(node) => match store.read_file(node) {
                Ok(bytes) => bytes,
                Err(error) if node.is_canvas() => {
                    skipped.insert(id.clone(), error);
                    canvas_links.push((id.clone(), known_links.unwrap_or_default()));
                    continue;
                }
                Err(error) => return Err(error),
            },
            None => Vec::new(),
        };
        let Some(downloaded) = plan.snapshot.files.get(id) else {
            continue;
        };
        let downloaded = downloaded.read()?;
        // Versions never change, and one of a damaged note cannot be read.
        if node.system.is_some() && current == *downloaded {
            continue;
        }
        // Open editors receive what this applies, so it must hold bytes rather than references.
        // Versions are never open and are stored as they arrive.
        let downloaded = if node.is_canvas() && node.system.is_none() {
            inline_media(store, &plan.snapshot, &downloaded)
        } else {
            Cow::Borrowed(downloaded.as_ref())
        };
        let mut canvas_doc = None;
        let mut canvas_update = Vec::new();
        let mut canvas_replaced = false;
        let mut canvas_lineage = None;
        let bytes = if node.is_canvas() {
            let replaced = captured
                .operations
                .iter()
                .any(|op| op["nodeId"] == *id && op["replaceFile"] == true);
            let new_replacement = store
                .outbox
                .iter()
                .any(|op| op["nodeId"] == *id && op["replaceFile"] == true);
            let pending = remaining.contains(id)
                || !captured.converted.contains(id)
                    && captured
                        .operations
                        .iter()
                        .any(|op| op["kind"] == "push-note" && op["nodeId"] == *id);
            match pull_canvas(
                &current,
                &downloaded,
                pending,
                replaced && !remaining.contains(id),
                new_replacement,
            ) {
                Ok(pulled) => {
                    canvas_update = pulled.update;
                    canvas_replaced = pulled.replaced;
                    canvas_lineage = document::lineage(&pulled.canvas).filter(|_| !pulled.replaced);
                    if pulled.ahead {
                        ahead.push(id.clone());
                    }
                    if pulled.unseen {
                        unseen.push(id.clone());
                    }
                    let bytes = document::bytes(&pulled.canvas);
                    canvas_doc = Some(pulled.canvas);
                    bytes
                }
                Err(_) if current.is_empty() => downloaded.to_vec(),
                Err(error) => {
                    skipped.insert(id.clone(), error);
                    canvas_links.push((id.clone(), known_links.unwrap_or_default()));
                    continue;
                }
            }
        } else if remaining.contains(id) {
            current.clone()
        } else {
            downloaded.to_vec()
        };
        if bytes != current {
            // One whose original cannot be kept is not replaced, and holds up no other note.
            if canvas_replaced && !document::has_canvas_header(&current) {
                if let Err(error) = store.keep_original(id) {
                    skipped.insert(id.clone(), error);
                    canvas_links.push((id.clone(), known_links.unwrap_or_default()));
                    continue;
                }
            }
            writes.push(FileWrite {
                name: file_name(node)?,
                bytes: Some(STANDARD.encode(&bytes)),
            });
            changes.changed.push(id.clone());
            if node.is_canvas() {
                if canvas_replaced {
                    store.converted.insert(id.clone());
                    store.sync.document_generations.remove(id);
                }
                let generation = store
                    .sync
                    .document_generations
                    .entry(id.clone())
                    .or_insert_with(|| uuid::Uuid::new_v4().to_string())
                    .clone();
                store.pin_media(id, &canvas_update);
                changes.documents.push(super::DocumentNotification {
                    node_id: id.clone(),
                    bytes: canvas_update,
                    source_session: None,
                    origin: "repository".into(),
                    generation,
                    lineage: canvas_lineage,
                    replacement: canvas_replaced,
                });
            }
        }
        // Looked at here and not when converting, which a run that was cut off no longer does.
        if node.is_canvas()
            && document::has_canvas_header(&bytes)
            && !document::has_canvas_header(&current)
            && (captured.converted.contains(id)
                || previous.node(id).is_some_and(conversion::is_legacy))
            && conversion::lacks_media(&bytes, |hash| match plan.snapshot.files.get(hash) {
                Some(file) => file.read().ok().map(Cow::into_owned),
                None => store.read_media(hash),
            })
        {
            incomplete.insert(id.clone());
        }
        if let Some(doc) = canvas_doc {
            if node.system.is_none() {
                canvas_links.push((id.clone(), document::links(&doc)));
            }
            if store.documents.contains_key(id) {
                store.documents.insert(id.clone(), doc);
            }
        }
    }
    // Their file here still has the old format, whatever the other device's record says.
    for id in skipped.keys() {
        let ours = previous.node(id).filter(|node| conversion::is_legacy(node));
        if let (Some(ours), Some(node)) = (ours, plan.snapshot.manifest.nodes.get_mut(id)) {
            node.file_type = ours.file_type.clone();
            node.system = ours.system.clone();
        }
    }
    for (id, links) in canvas_links {
        plan.snapshot.manifest.set_links(&id, links);
    }
    let mut removed_media = Vec::new();
    for (id, node) in &previous.nodes {
        if let Some(next) = plan.snapshot.manifest.node(id) {
            if next != node {
                changes.changed.push(id.clone());
            }
        } else {
            if node.is_media() {
                removed_media.push(node.clone());
                continue;
            }
            changes.deleted.push(id.clone());
            if node.is_file() {
                writes.push(FileWrite {
                    name: file_name(node)?,
                    bytes: None,
                });
                store.documents.remove(id);
            }
        }
    }
    store.replace_metadata(plan.snapshot.manifest);
    for (id, base_revision) in recovered_updates {
        store.queue(
            "push-note",
            Some(&id),
            json!({"baseFileRevision":base_revision}),
        );
        store.queue("upsert-manifest-node", Some(&id), json!({}));
    }
    for id in ahead {
        store.queue("push-note", Some(&id), json!({}));
        changes.wake_remote = true;
    }
    for id in unseen {
        let revisions = &mut plan.snapshot.sync.file_revisions;
        match store.sync.file_revisions.get(&id) {
            Some(seen) => revisions.insert(id, seen.clone()),
            None => revisions.remove(&id),
        };
    }
    let generations = std::mem::take(&mut store.sync.document_generations);
    let link_index_version = store.sync.link_index_version;
    store.sync = plan.snapshot.sync;
    store.sync.document_generations = generations;
    store.sync.link_index_version = link_index_version;
    store.sync.skipped = skipped;
    store.sync.unconverted = captured.unconverted;
    store.sync.incomplete = incomplete;
    store.sync.last_remote_sync_at = Some(now());
    store.commit(writes)?;
    for id in &captured.refetch {
        if let Some(wanted) = store.repair_media.get_mut(id) {
            *wanted = false;
        }
    }
    changes.wake_remote |= media_cleanup::settle_removed(store, removed_media)?;
    Ok(changes)
}

impl RepositoryEngine {
    fn basis_dir(&self) -> std::path::PathBuf {
        self.cache_dir
            .join("repository-bases")
            .join(super::store::revision(self.id.as_bytes()))
    }

    pub(super) async fn clean_bases(&self) -> Result<(), String> {
        let active = self
            .with_store(|store| Ok(store.sync.basis_id.clone()))
            .await?;
        let root = self.basis_dir();
        tauri::async_runtime::spawn_blocking(move || {
            if !root.exists() {
                return Ok(());
            }
            for entry in std::fs::read_dir(root).map_err(|error| error.to_string())? {
                let entry = entry.map_err(|error| error.to_string())?;
                let id = entry.file_name().to_string_lossy().to_string();
                if uuid::Uuid::parse_str(&id).is_ok() && Some(&id) != active.as_ref() {
                    crate::repository_bootstrap::reject_symlink(&entry.path())?;
                    std::fs::remove_dir_all(entry.path()).map_err(|error| error.to_string())?;
                }
            }
            Ok::<_, String>(())
        })
        .await
        .map_err(|error| error.to_string())?
    }

    pub(super) async fn synchronize(
        &self,
        app: &AppHandle,
        refresh_auth: bool,
        conversion: Option<Arc<Conversion>>,
    ) -> Result<(), String> {
        let trace = telemetry::SyncTrace::new();
        let started = std::time::Instant::now();
        let waiting = trace.phase("network_lock_wait");
        // Held until diagnostics are emitted: `repository_release` waits on this lock, so the
        // app cannot finish closing before the event for a shutdown-blocking sync is sent.
        let _network = self.network_lock.lock().await;
        drop(waiting);
        let sync = trace.scope(self.synchronize_traced(app, refresh_auth, conversion));
        tokio::pin!(sync);
        // Delayed so the ~300ms no-op check every 30s doesn't flash a syncing state.
        let result = tokio::select! {
            result = &mut sync => result,
            _ = tokio::time::sleep(std::time::Duration::from_secs(1)) => {
                self.syncing.store(true, Ordering::Relaxed);
                let _ = app.emit("repository-status", self.status().await);
                let result = sync.await;
                self.syncing.store(false, Ordering::Relaxed);
                let _ = app.emit("repository-status", self.status().await);
                result
            }
        };
        let status = self.status().await;
        // Inside the network lock, so no sync can change what this scan is looking at.
        if result.is_ok() && status.last_error.is_none() {
            let cleaned = self
                .with_store(|state| media_cleanup::clean(state, now()))
                .await;
            if let Ok(removed @ 1..) = cleaned {
                trace.set("media_removed", removed as u64);
                self.wake.notify_one();
            }
        }
        trace.set("duration_ms", started.elapsed().as_millis() as u64);
        trace.set("pending_writes_end", status.pending_remote_writes as u64);
        trace.set(
            "outcome",
            if result.is_err() {
                "error"
            } else if status.last_error.is_some() {
                "recovery_required"
            } else {
                "success"
            },
        );
        let fields = trace.fields();
        if fields
            .get("pending_writes_start")
            .and_then(Value::as_u64)
            .unwrap_or(0)
            > 0
            || fields.contains_key("plan_ms")
            || fields.contains_key("media_removed")
            || result.is_err()
            || status.last_error.is_some()
            || started.elapsed().as_secs() >= 5
        {
            trace.set("sync_id", uuid::Uuid::new_v4().to_string());
            trace.set("repository_key", super::store::revision(self.id.as_bytes()));
            let _ = app.emit(
                "repository-sync-diagnostics",
                json!({
                    "repositoryId": self.id,
                    "properties": trace.fields(),
                }),
            );
        }
        result
    }

    async fn synchronize_traced(
        &self,
        app: &AppHandle,
        refresh_auth: bool,
        conversion: Option<Arc<Conversion>>,
    ) -> Result<(), String> {
        let trace = telemetry::current();
        let Some(mut source) = self.source.lock().await.clone() else {
            return Ok(());
        };
        trace.set(
            "repository_kind",
            match &source {
                RepositorySource::Github { .. } => "github",
                RepositorySource::GoogleDrive { .. } => "google-drive",
            },
        );
        let result = async {
            if refresh_auth || source_token(&source).is_empty() {
                let _auth = trace.phase("auth");
                let token = app
                    .state::<RepositoryManager>()
                    .token(app, self, false)
                    .await?;
                set_token(&mut source, token);
            }
            let mut outcome = self
                .cycle_converting(
                    source.clone(),
                    &RemoteEndpoints::default(),
                    conversion.clone(),
                )
                .await;
            if outcome.as_ref().is_err_and(|error| error.contains("(401)")) {
                trace.add("auth_retry_count", 1);
                let auth = trace.phase("auth");
                let token = app
                    .state::<RepositoryManager>()
                    .token(app, self, true)
                    .await?;
                set_token(&mut source, token);
                drop(auth);
                outcome = self
                    .cycle_converting(source.clone(), &RemoteEndpoints::default(), conversion)
                    .await;
            }
            *self.source.lock().await = Some(source);
            outcome
        }
        .await;
        let result = match result {
            // Asked for, so not a failure to show.
            Err(error) if error == conversion::CANCELLED => Ok(Changes::default()),
            result => result,
        };
        if result.is_err() && !trace.fields().contains_key("last_failed_stage") {
            trace.record_failure();
        }
        self.online.store(result.is_ok(), Ordering::Relaxed);
        *self.error.lock().unwrap() = result.as_ref().err().cloned();
        match result {
            Ok(changes) => {
                if changes.wake_remote {
                    self.wake.notify_one();
                }
                self.last_checked_at.store(now(), Ordering::Relaxed);
                let _ = app.emit("repository-status", self.status().await);
                let _ = app.emit("repository-data", json!({"repositoryId": self.id, "changed": changes.changed, "deleted": changes.deleted}));
                for notification in changes.documents {
                    self.emit_document_change(&notification, |event, payload| {
                        let _ = app.emit(event, payload);
                    });
                    let app = app.clone();
                    let id = self.id.clone();
                    tauri::async_runtime::spawn(async move {
                        crate::iroh_transport::broadcast_document(
                            &app,
                            &id,
                            &notification.node_id,
                            notification.bytes,
                            notification.lineage,
                        )
                        .await;
                    });
                }
                Ok(())
            }
            Err(error) => {
                let _ = app.emit("repository-status", self.status().await);
                Err(error)
            }
        }
    }

    #[cfg(test)]
    pub(super) async fn cycle(
        &self,
        source: RepositorySource,
        endpoints: &RemoteEndpoints,
    ) -> Result<Changes, String> {
        self.cycle_converting(source, endpoints, None).await
    }

    /// With `conversion` it also publishes the library in version 1.
    pub(super) async fn cycle_converting(
        &self,
        source: RepositorySource,
        endpoints: &RemoteEndpoints,
        conversion: Option<Arc<Conversion>>,
    ) -> Result<Changes, String> {
        let trace = telemetry::current();
        trace.add("cycle_count", 1);
        let capture_phase = trace.phase("capture");
        let run = conversion.clone();
        let captured = self
            .with_store(move |store| capture(store, conversion))
            .await?;
        drop(capture_phase);
        if !trace.fields().contains_key("pending_writes_start") {
            trace.set("pending_writes_start", captured.operations.len() as u64);
        }
        trace.set(
            "document_count",
            captured
                .snapshot
                .manifest
                .nodes
                .values()
                .filter(|node| node.is_file() && !node.is_media())
                .count() as u64,
        );
        for (kind, count_field, bytes_field) in [
            ("file-version", "version_count", "version_bytes"),
            ("media", "media_count", "media_bytes"),
        ] {
            let (count, bytes) = captured
                .snapshot
                .manifest
                .nodes
                .values()
                .filter(|node| node.system_kind() == Some(kind))
                .fold((0u64, 0u64), |(count, bytes), node| {
                    let length = node
                        .system
                        .as_ref()
                        .map_or(0, |system| system["byteLength"].as_u64().unwrap_or(0));
                    (count + 1, bytes + length)
                });
            trace.set(count_field, count);
            trace.set(bytes_field, bytes);
        }
        let head_check = trace.phase("remote_check");
        let mut unchanged_head = false;
        let mut pending_drive_deletions = false;
        if let RepositorySource::Github {
            owner,
            repo,
            branch,
            token,
        } = &source
        {
            let client = RemoteClient::new(token.clone(), true)?;
            let head = github_head(&client, endpoints, owner, repo, branch).await?;
            unchanged_head = captured.snapshot.sync.head_revision.as_deref() == Some(&head);
            if captured.operations.is_empty()
                && unchanged_head
                && captured.snapshot.sync.sidecars
                && !captured.retry_skipped
                && captured.refetch.is_empty()
                && run.is_none()
            {
                return Ok(Changes::default());
            }
        }
        if let RepositorySource::GoogleDrive { folder_id, token } = &source {
            let client = RemoteClient::new(token.clone(), false)?;
            unchanged_head =
                drive_unchanged(&client, endpoints, folder_id, &captured.snapshot).await?;
            pending_drive_deletions = drive_deletions_path(&self.cache_dir, folder_id).exists();
            if captured.operations.is_empty()
                && unchanged_head
                && !pending_drive_deletions
                && captured.snapshot.sync.sidecars
                && !captured.retry_skipped
                && captured.refetch.is_empty()
                && run.is_none()
            {
                return Ok(Changes::default());
            }
        }
        drop(head_check);
        trace.set("remote_unchanged", unchanged_head);
        let stage = self
            .cache_dir
            .join("repository-sync")
            .join(uuid::Uuid::new_v4().to_string());
        tokio::fs::create_dir_all(stage.join("files"))
            .await
            .map_err(|error| error.to_string())?;
        let result = async {
            let basis_read = trace.phase("read_basis");
            let cache = self.basis_dir();
            let sync = captured.snapshot.sync.clone();
            let basis =
                tauri::async_runtime::spawn_blocking(move || Snapshot::read_basis(&cache, &sync))
                    .await
                    .map_err(|error| error.to_string())??;
            let mut cached = basis
                .as_ref()
                .map(|basis| basis.cached_files(&self.basis_dir()))
                .transpose()?
                .unwrap_or_default();
            drop(basis_read);
            // The cached copy of damaged media may be damaged the same way, as a hard link is.
            let mut stale = false;
            for id in &captured.refetch {
                stale |= cached.remove(&format!("{id}.media")).is_some();
            }
            let basis = basis.filter(|basis| unchanged_head && !stale && basis.sync.sidecars);
            trace.set("basis_reused", basis.is_some());
            let mut remote = match basis {
                Some(basis) => basis,
                _ => {
                    let download_phase = trace.phase("download");
                    let (files, bytes) = download::download_repository_cached(
                        &stage,
                        source.clone(),
                        endpoints,
                        &cached,
                        (endpoints.github == RemoteEndpoints::default().github)
                            .then_some(self.cache_dir.as_path()),
                    )
                    .await?;
                    trace.add("download_snapshot_file_count", files as u64);
                    trace.add("download_bytes", bytes);
                    drop(download_phase);
                    let _read = trace.phase("read_remote_snapshot");
                    let path = stage.clone();
                    tauri::async_runtime::spawn_blocking(move || Snapshot::read(&path))
                        .await
                        .map_err(|error| error.to_string())??
                }
            };
            if remote.sync.sidecars && captured.snapshot.sync.sidecars {
                for id in captured.snapshot.manifest.nodes.keys() {
                    let path = format!("files/{id}{}", metadata::SUFFIX);
                    let published = captured.snapshot.sync.file_revisions.contains_key(id) || captured.snapshot.sync.metadata_entries.contains_key(&path) || cached.contains_key(&path);
                    if published && remote.manifest.node(id).is_none() && !remote.manifest.is_deleted(id) {
                        remote.corrupt.push(path);
                    }
                }
            }
            if !remote.corrupt.is_empty() {
                return self.with_store(move |store| {
                    let local = metadata::records(&store.manifest)?;
                    let mut readable = remote.records.clone();
                    for id in store.manifest.nodes.keys() {
                        if remote.manifest.node(id).is_none() && !remote.manifest.is_deleted(id) {
                            let path = format!("files/{id}{}", metadata::SUFFIX);
                            readable.insert(path.clone(), local[&path].clone());
                        }
                    }
                    if remote.corrupt.iter().any(|path|path == metadata::SETTINGS) { readable.insert(metadata::SETTINGS.into(), local[metadata::SETTINGS].clone()); }
                    remote.manifest = metadata::assemble(&readable)?;
                    remote.sync.sidecars = false;
                    let error = format!("Remote repository metadata requires recovery; remote sync is paused: {}", remote.corrupt.join(", "));
                    let changes = publish(store, Captured { operations: Vec::new(), ..captured }, Plan { snapshot:remote,additions:HashMap::new(),deletions:Vec::new() })?;
                    super::store::atomic_write(&store.root.join(".native-recovery-error"), error.as_bytes())?;
                    store.recovery_error = Some(error);
                    Ok(changes)
                }).await;
            }
            let planning = trace.phase("plan");
            let converted = stage.join("converted");
            let (captured, mut plan) = tauri::async_runtime::spawn_blocking(move || {
                let mut captured = captured;
                let planned = if captured.conversion.is_some() {
                    conversion::with_large_stack(|| plan(&mut captured, remote, &converted))??
                } else {
                    plan(&mut captured, remote, &converted)?
                };
                Ok::<_, String>((captured, planned))
            })
            .await
            .map_err(|error| error.to_string())??;
            drop(planning);
            trace.add("upload_file_count", plan.additions.len() as u64);
            trace.add("upload_bytes", plan.additions.values().map(SnapshotFile::len).sum());
            trace.add("delete_file_count", plan.deletions.len() as u64);
            if let Some(run) = &run {
                run.check()?;
            }
            let captured = if captured.converting.is_empty() {
                captured
            } else {
                self.with_store(move |store| {
                    record_conversions(store, &captured)?;
                    Ok(captured)
                })
                .await?
            };
            if !plan.additions.is_empty() || !plan.deletions.is_empty() || pending_drive_deletions {
                let _upload = trace.phase("upload");
                upload(&self.cache_dir, &source, endpoints, &mut plan).await?;
            }
            let save_basis = trace.phase("save_basis");
            let cache = self.basis_dir();
            let mut plan = tauri::async_runtime::spawn_blocking(move || {
                plan.snapshot.save_basis(&cache, &cached)?;
                Ok::<_, String>(plan)
            })
            .await
            .map_err(|error| error.to_string())??;
            drop(save_basis);
            let _publish = trace.phase("publish");
            plan.snapshot.sync.last_remote_sync_at = Some(now());
            self.with_store(move |store| publish(store, captured, plan))
                .await
        }
        .await;
        if result.is_err() {
            trace.record_failure();
        }
        let _cleanup = trace.phase("cleanup");
        let _ = tokio::fs::remove_dir_all(stage).await;
        let _ = self.clean_bases().await;
        result
    }
}

fn source_token(source: &RepositorySource) -> &str {
    match source {
        RepositorySource::Github { token, .. } | RepositorySource::GoogleDrive { token, .. } => {
            token
        }
    }
}

fn set_token(source: &mut RepositorySource, next: String) {
    match source {
        RepositorySource::Github { token, .. } | RepositorySource::GoogleDrive { token, .. } => {
            *token = next
        }
    }
}

async fn github_head(
    client: &RemoteClient,
    endpoints: &RemoteEndpoints,
    owner: &str,
    repo: &str,
    branch: &str,
) -> Result<String, String> {
    let head = client
        .json(
            "GitHub branch request failed",
            Method::GET,
            endpoint(
                &endpoints.github,
                &["repos", owner, repo, "branches", branch],
            )?,
            None,
        )
        .await;
    let payload = match head {
        Ok(payload) => payload,
        Err(error) => {
            let branches = client
                .json(
                    "GitHub branch list failed",
                    Method::GET,
                    endpoint(&endpoints.github, &["repos", owner, repo, "branches"])?,
                    None,
                )
                .await;
            match branches {
                Ok(branches) if branches.as_array().is_some_and(Vec::is_empty) => {}
                Ok(_) => return Err(format!("{error}; the repository has no such branch")),
                Err(list_error) => return Err(format!("{error}; {list_error}")),
            }
            // A new repository has no branch to read or push onto until its first commit, and
            // GitHub's Git Data API refuses empty repositories; the contents API creates one.
            client
                .json(
                    "GitHub repository initialization failed",
                    Method::PUT,
                    endpoint(
                        &endpoints.github,
                        &["repos", owner, repo, "contents", "README.md"],
                    )?,
                    Some(json!({
                        "message": "Initialize repository",
                        "content": STANDARD.encode(format!("# {repo}\n")),
                        "branch": branch,
                    })),
                )
                .await?
        }
    };
    payload["commit"]["sha"]
        .as_str()
        .filter(|value| git2::Oid::from_str(value).is_ok())
        .map(str::to_owned)
        .ok_or("Invalid GitHub branch revision".into())
}

async fn observed_commit(
    client: &RemoteClient,
    endpoints: &RemoteEndpoints,
    owner: &str,
    repo: &str,
    branch: &str,
    commit: &str,
) -> Result<bool, String> {
    let head = github_head(client, endpoints, owner, repo, branch).await?;
    if head == commit {
        return Ok(true);
    }
    let compare = client
        .json(
            "GitHub push verification failed",
            Method::GET,
            endpoint(
                &endpoints.github,
                &[
                    "repos",
                    owner,
                    repo,
                    "compare",
                    &format!("{commit}...{head}"),
                ],
            )?,
            None,
        )
        .await;
    // GitHub 404s a commit it never received, which is a failed push rather than a failed check.
    if compare.as_ref().is_err_and(|error| error.contains("(404)")) {
        return Ok(false);
    }
    let compare = compare?;
    Ok(compare["status"] == "ahead" || compare["status"] == "identical")
}

async fn upload(
    cache_dir: &Path,
    source: &RepositorySource,
    endpoints: &RemoteEndpoints,
    plan: &mut Plan,
) -> Result<(), String> {
    match source {
        RepositorySource::Github {
            owner,
            repo,
            branch,
            token,
        } => {
            for (path, file) in &plan.additions {
                if file.len() > 100_000_000 {
                    return Err(format!("File {path} exceeds the 100 MB GitHub sync limit"));
                }
            }
            let client = RemoteClient::new(token.clone(), true)?;
            let expected = plan
                .snapshot
                .sync
                .head_revision
                .clone()
                .ok_or("GitHub snapshot revision unavailable")?;
            let mut pushed = None;
            if endpoints.github == RemoteEndpoints::default().github {
                let stage_id = uuid::Uuid::new_v4().to_string();
                let stage = cache_dir.join("git-sync").join(&stage_id);
                tokio::fs::create_dir_all(&stage)
                    .await
                    .map_err(|error| error.to_string())?;
                let mut additions = Vec::new();
                for (index, (path, file)) in plan.additions.iter().enumerate() {
                    tokio::fs::write(stage.join(index.to_string()), file.read()?)
                        .await
                        .map_err(|error| error.to_string())?;
                    additions.push(GitPushFile {
                        path: path.clone(),
                        index,
                    });
                }
                let request = GitPushRequest {
                    owner: owner.clone(),
                    repo: repo.clone(),
                    branch: branch.clone(),
                    token: token.clone(),
                    expected_head_oid: expected.clone(),
                    message: "Sync notes".into(),
                    staging_id: stage_id,
                    additions,
                    deletions: plan.deletions.clone(),
                };
                let cache_dir = cache_dir.to_owned();
                let trace = telemetry::current();
                let native_phase = trace.phase("git_native");
                let native = tauri::async_runtime::spawn_blocking(move || {
                    trace.sync_scope(|| crate::github_push::push_batch(&cache_dir, request))
                })
                .await
                .map_err(|error| error.to_string())?;
                drop(native_phase);
                if !native
                    .as_ref()
                    .is_ok_and(|response| response.status == "pushed")
                {
                    telemetry::current().record_failure();
                }
                telemetry::current().set(
                    "git_native_outcome",
                    match &native {
                        Ok(response) => response.status,
                        Err(_) => "error",
                    },
                );
                // `github_push` errors are fixed labels with a git2 class/code, never server text.
                if let Some(error) = match &native {
                    Ok(response) => response.failure_reason.as_ref(),
                    Err(error) => Some(error),
                } {
                    telemetry::current().set("git_native_error", error.as_str());
                }
                let _ = tokio::fs::remove_dir_all(stage).await;
                match native {
                    Ok(response) if response.status == "head-conflict" => {
                        return Err("GitHub branch changed during sync; retrying".into())
                    }
                    Ok(response) => {
                        if let Some(commit) = response.commit_oid {
                            if response.status == "pushed"
                                || observed_commit(&client, endpoints, owner, repo, branch, &commit)
                                    .await?
                            {
                                pushed = Some(commit);
                            }
                        }
                    }
                    Err(_) => {}
                }
            }
            let commit = match pushed {
                Some(commit) => commit,
                None => {
                    let trace = telemetry::current();
                    trace.add("git_rest_count", 1);
                    if endpoints.github == RemoteEndpoints::default().github {
                        trace.add("git_rest_fallback_count", 1);
                    }
                    let _rest = trace.phase("git_rest");
                    github_rest_push(
                        &client,
                        endpoints,
                        owner,
                        repo,
                        branch,
                        &expected,
                        &plan.additions,
                        &plan.deletions,
                    )
                    .await?
                }
            };
            plan.snapshot.sync.head_revision = Some(commit);
            plan.snapshot.sync.sidecars = true;
            for (id, node) in &plan.snapshot.manifest.nodes {
                if !node.is_file() {
                    continue;
                }
                if let Some(file) = plan.additions.get(&format!("files/{}", file_name(node)?)) {
                    plan.snapshot
                        .sync
                        .file_revisions
                        .insert(id.clone(), Some(blob_sha(&file.read()?)?));
                }
            }
        }
        RepositorySource::GoogleDrive { folder_id, token } => {
            let client = RemoteClient::new(token.clone(), false)?;
            drive_push(cache_dir, &client, endpoints, folder_id, plan).await?;
        }
    }
    Ok(())
}

async fn github_rest_push(
    client: &RemoteClient,
    endpoints: &RemoteEndpoints,
    owner: &str,
    repo: &str,
    branch: &str,
    expected: &str,
    additions: &HashMap<String, SnapshotFile>,
    deletions: &[String],
) -> Result<String, String> {
    let url = |parts: &[&str]| {
        let mut segments = vec!["repos", owner, repo];
        segments.extend(parts);
        endpoint(&endpoints.github, &segments)
    };
    if github_head(client, endpoints, owner, repo, branch).await? != expected {
        return Err("GitHub branch changed during sync; retrying".into());
    }
    let parent = client
        .json(
            "GitHub commit request failed",
            Method::GET,
            url(&["git", "commits", expected])?,
            None,
        )
        .await?;
    let mut tree = Vec::new();
    for (path, file) in additions {
        let blob = client
            .json(
                "GitHub blob upload failed",
                Method::POST,
                url(&["git", "blobs"])?,
                Some(json!({"content": STANDARD.encode(file.read()?), "encoding": "base64"})),
            )
            .await?;
        tree.push(json!({"path": path, "mode": "100644", "type": "blob", "sha": blob["sha"]}));
    }
    for path in deletions {
        tree.push(json!({"path": path, "mode": "100644", "type": "blob", "sha": null}));
    }
    let tree = client
        .json(
            "GitHub tree upload failed",
            Method::POST,
            url(&["git", "trees"])?,
            Some(json!({"base_tree": parent["tree"]["sha"], "tree": tree})),
        )
        .await?;
    let commit = client
        .json(
            "GitHub commit upload failed",
            Method::POST,
            url(&["git", "commits"])?,
            Some(json!({"message": "Sync notes", "tree": tree["sha"], "parents": [expected]})),
        )
        .await?;
    let commit = commit["sha"]
        .as_str()
        .filter(|sha| git2::Oid::from_str(sha).is_ok())
        .ok_or("GitHub commit revision unavailable")?
        .to_owned();
    if github_head(client, endpoints, owner, repo, branch).await? != expected {
        return Err("GitHub branch changed during sync; retrying".into());
    }
    let mut segments = vec!["git", "refs", "heads"];
    segments.extend(branch.split('/'));
    let updated = client
        .json(
            "GitHub branch update failed",
            Method::PATCH,
            url(&segments)?,
            Some(json!({"sha": commit, "force": false})),
        )
        .await;
    if updated.is_err() && !observed_commit(client, endpoints, owner, repo, branch, &commit).await?
    {
        return Err(updated.unwrap_err());
    }
    Ok(commit)
}

fn drive_deletions_path(cache_dir: &Path, folder: &str) -> std::path::PathBuf {
    cache_dir.join(format!(
        ".drive-deletions-{}.json",
        super::store::revision(folder.as_bytes())
    ))
}

async fn drive_records(
    client: &RemoteClient,
    endpoints: &RemoteEndpoints,
    files_folder: &str,
    additions: &HashMap<String, SnapshotFile>,
    sync: &mut SyncState,
    mut paths: Vec<String>,
) -> Result<(), String> {
    paths.sort();
    for path in paths {
        let name = path.strip_prefix("files/").unwrap();
        let existing = find_drive(client, endpoints, files_folder, name, false).await?;
        let bytes = &additions[&path].read()?;
        let entry = if sync.sidecars && existing.as_ref() != sync.metadata_entries.get(&path) {
            if !drive_bytes_match(client, endpoints, existing.as_ref(), bytes).await? {
                return Err("Google Drive node metadata changed during sync; retrying".into());
            }
            existing.unwrap()
        } else {
            drive_metadata_write(client, endpoints, files_folder, name, existing, bytes).await?
        };
        sync.metadata_entries.insert(path, entry);
    }
    Ok(())
}

async fn drive_push(
    cache_dir: &Path,
    client: &RemoteClient,
    endpoints: &RemoteEndpoints,
    folder: &str,
    plan: &mut Plan,
) -> Result<(), String> {
    let journal = cache_dir.join(format!(
        ".drive-uploads-{}.json",
        super::store::revision(folder.as_bytes())
    ));
    let mut uploads: HashMap<String, DriveUpload> = match std::fs::read(&journal) {
        Ok(bytes) => {
            serde_json::from_slice(&bytes).map_err(|_| "Unreadable Google Drive upload journal")?
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => HashMap::new(),
        Err(error) => return Err(error.to_string()),
    };
    let deletion_journal = drive_deletions_path(cache_dir, folder);
    let mut deletions: HashMap<String, DriveEntry> = match std::fs::read(&deletion_journal) {
        Ok(bytes) => serde_json::from_slice(&bytes)
            .map_err(|_| "Unreadable Google Drive deletion journal")?,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => HashMap::new(),
        Err(error) => return Err(error.to_string()),
    };
    let save_uploads = |uploads: &HashMap<String, DriveUpload>| {
        super::store::atomic_write(
            &journal,
            &serde_json::to_vec(uploads).map_err(|error| error.to_string())?,
        )
    };
    let head_name = if plan.snapshot.sync.sidecars {
        metadata::SETTINGS
    } else {
        "manifest.json"
    };
    let head = find_drive(client, endpoints, folder, head_name, false).await?;
    if head
        .as_ref()
        .and_then(|entry| entry.head_revision_id.as_ref())
        != plan.snapshot.sync.head_revision.as_ref()
    {
        return Err("Google Drive metadata changed during sync; retrying".into());
    }
    let files_folder = match find_drive(client, endpoints, folder, "files", true).await? {
        Some(entry) => entry.id,
        None => client.json("Google Drive folder creation failed", Method::POST, endpoint(&endpoints.drive, &["files"])?, Some(json!({"name": "files", "mimeType": "application/vnd.google-apps.folder", "parents": [folder]}))).await?["id"].as_str().ok_or("Google Drive folder ID unavailable")?.to_owned(),
    };
    let nodes = &plan.snapshot.manifest.nodes;
    let media_names: HashSet<String> = (nodes.values().filter(|node| node.is_media()))
        .map(file_name)
        .collect::<Result<_, _>>()?;
    let is_media = |path: &str| media_names.contains(path.trim_start_matches("files/"));
    let version_names: HashSet<String> = (nodes.values())
        .filter(|node| node.is_file() && node.system.is_some())
        .map(file_name)
        .collect::<Result<_, _>>()?;
    let is_version = |path: &str| version_names.contains(path.trim_start_matches("files/"));
    let first_records: HashSet<String> = (nodes.iter())
        .filter(|(_, node)| node.is_media() || node.system.is_some())
        .map(|(id, _)| format!("files/{id}{}", metadata::SUFFIX))
        .collect();
    let (first_records, records): (Vec<_>, Vec<_>) = (plan.additions.keys().cloned())
        .filter(|path| metadata::is_metadata_path(path))
        .partition(|path| first_records.contains(path));
    let mut contents: Vec<_> = (plan.additions.iter())
        .filter(|(path, _)| path.starts_with("files/") && !metadata::is_metadata_path(path))
        .collect();
    contents.sort_by_key(|(path, _)| (!is_media(path), !is_version(path), *path));
    // Media, versions and their records go first: after an interruption no note may refer to media
    // that nothing lists, or have replaced content that no listed version holds.
    let mut unlisted = Some(first_records);
    for (path, file) in contents {
        let bytes: &[u8] = &file.read()?;
        if !is_media(path) && !is_version(path) {
            if let Some(paths) = unlisted.take() {
                let sync = &mut plan.snapshot.sync;
                drive_records(
                    client,
                    endpoints,
                    &files_folder,
                    &plan.additions,
                    sync,
                    paths,
                )
                .await?;
            }
        }
        let name = path
            .strip_prefix("files/")
            .ok_or("Invalid repository upload path")?;
        let mut existing = find_drive(client, endpoints, &files_folder, name, false).await?;
        let id = plan.snapshot.manifest.nodes.iter().find_map(|(id, node)| {
            (file_name(node).ok().as_deref() == Some(name)).then_some(id.clone())
        });
        let unpublished = id
            .as_ref()
            .is_some_and(|id| !plan.snapshot.sync.file_ids.contains_key(id));
        let restored = existing
            .as_ref()
            .is_some_and(|entry| deletions.get(name) == Some(entry));
        if restored {
            let upload = uploads.entry(name.into()).or_insert_with(|| DriveUpload {
                marker: uuid::Uuid::new_v4().to_string(),
                revision: None,
                content_revision: String::new(),
            });
            upload.revision = existing
                .as_ref()
                .and_then(|entry| entry.head_revision_id.clone());
            upload.content_revision = super::store::revision(bytes);
            save_uploads(&uploads)?;
        }
        let mut reuse = false;
        if unpublished && !restored {
            if let Some(entry) = &existing {
                let owned = uploads.get(name).filter(|upload| {
                    entry.app_properties.get("myelinUpload") == Some(&upload.marker)
                        || deletions
                            .get(name)
                            .is_some_and(|previous| previous.id == entry.id)
                });
                if !owned.is_some_and(|upload| {
                    upload.revision.is_some() && upload.revision == entry.head_revision_id
                }) {
                    let mut url = endpoint(&endpoints.drive, &["files", &entry.id])?;
                    if let Some(revision) = &entry.head_revision_id {
                        url = endpoint(
                            &endpoints.drive,
                            &["files", &entry.id, "revisions", revision],
                        )?;
                    }
                    url.query_pairs_mut().append_pair("alt", "media");
                    let remote_bytes = require_success(
                        client
                            .request("Google Drive download failed", Method::GET, url, None)
                            .await?,
                        "Google Drive download failed",
                    )
                    .await?
                    .bytes()
                    .await
                    .map_err(|_| "Google Drive download unreadable")?;
                    reuse = remote_bytes.as_ref() == bytes;
                    // Media is named by its content, so another device's unfinished upload is safe to replace.
                    if !reuse
                        && !is_media(path)
                        && !owned.is_some_and(|upload| {
                            super::store::revision(&remote_bytes) == upload.content_revision
                                || (upload.revision.is_none() && remote_bytes.is_empty())
                        })
                    {
                        return Err("Google Drive file changed during sync; retrying".into());
                    }
                    if find_drive(client, endpoints, &files_folder, name, false).await? != existing
                    {
                        return Err("Google Drive file changed during sync; retrying".into());
                    }
                }
            } else {
                let upload = uploads.entry(name.into()).or_insert_with(|| DriveUpload {
                    marker: uuid::Uuid::new_v4().to_string(),
                    revision: None,
                    content_revision: super::store::revision(bytes),
                });
                upload.revision = None;
                upload.content_revision = super::store::revision(bytes);
                let marker = upload.marker.clone();
                save_uploads(&uploads)?;
                let mut url = endpoint(&endpoints.drive, &["files"])?;
                url.query_pairs_mut()
                    .append_pair("fields", "id,name,headRevisionId,appProperties");
                let created = client.json("Google Drive file creation failed", Method::POST, url,
                    Some(json!({"name": name, "parents": [&files_folder], "appProperties": {"myelinUpload": marker}}))).await?;
                existing = Some(
                    serde_json::from_value(created)
                        .map_err(|_| "Google Drive file revision unreadable")?,
                );
            }
            if !reuse {
                if let Some(upload) = uploads.get_mut(name) {
                    upload.revision = existing
                        .as_ref()
                        .and_then(|entry| entry.head_revision_id.clone());
                    upload.content_revision = super::store::revision(bytes);
                    save_uploads(&uploads)?;
                }
            }
        } else if let Some(id) = id.as_ref().filter(|_| !restored) {
            if existing
                .as_ref()
                .and_then(|entry| entry.head_revision_id.clone())
                != plan.snapshot.sync.file_revisions.get(id).cloned().flatten()
                || existing.as_ref().map(|entry| &entry.id) != plan.snapshot.sync.file_ids.get(id)
            {
                return Err("Google Drive file changed during sync; retrying".into());
            }
        }
        let entry = if reuse {
            existing.unwrap()
        } else {
            drive_write(client, endpoints, &files_folder, name, existing, bytes).await?
        };
        if let Some(upload) = uploads.get_mut(name) {
            upload.revision = entry.head_revision_id.clone();
            save_uploads(&uploads)?;
        }
        if restored {
            deletions.insert(name.into(), entry.clone());
            super::store::atomic_write(
                &deletion_journal,
                &serde_json::to_vec(&deletions).map_err(|error| error.to_string())?,
            )?;
        }
        if let Some(id) = id {
            plan.snapshot.sync.file_ids.insert(id.clone(), entry.id);
            plan.snapshot
                .sync
                .file_revisions
                .insert(id, entry.head_revision_id);
        }
    }
    for path in &plan.deletions {
        let name = path
            .strip_prefix("files/")
            .ok_or("Invalid repository delete path")?;
        if let Some(entry) = find_drive(client, endpoints, &files_folder, name, false).await? {
            if plan.snapshot.sync.file_ids.iter().any(|(id, file_id)| {
                file_id == &entry.id
                    && plan.snapshot.sync.file_revisions.get(id) == Some(&entry.head_revision_id)
            }) {
                deletions.entry(name.into()).or_insert(entry);
            }
        }
    }
    if !deletions.is_empty() {
        super::store::atomic_write(
            &deletion_journal,
            &serde_json::to_vec(&deletions).map_err(|error| error.to_string())?,
        )?;
    }
    if find_drive(client, endpoints, folder, head_name, false).await? != head {
        return Err("Google Drive metadata changed during sync; retrying".into());
    }
    let paths = unlisted.unwrap_or_default().into_iter().chain(records);
    let sync = &mut plan.snapshot.sync;
    drive_records(
        client,
        endpoints,
        &files_folder,
        &plan.additions,
        sync,
        paths.collect(),
    )
    .await?;
    if find_drive(client, endpoints, folder, head_name, false).await? != head {
        return Err("Google Drive metadata changed during sync; retrying".into());
    }
    let published_head = if let Some(file) = plan.additions.get(metadata::SETTINGS) {
        let bytes = &file.read()?;
        let existing = find_drive(client, endpoints, folder, metadata::SETTINGS, false).await?;
        let entry = drive_metadata_write(
            client,
            endpoints,
            folder,
            metadata::SETTINGS,
            existing,
            bytes,
        )
        .await?;
        plan.snapshot.sync.head_revision = entry.head_revision_id.clone();
        plan.snapshot
            .sync
            .metadata_entries
            .insert(metadata::SETTINGS.into(), entry.clone());
        Some(entry)
    } else {
        head.clone()
    };
    if let Some(file) = plan.additions.get("manifest.json") {
        let bytes = &file.read()?;
        let existing = find_drive(client, endpoints, folder, "manifest.json", false).await?;
        let expected = if plan.snapshot.sync.sidecars {
            plan.snapshot.sync.metadata_entries.get("manifest.json")
        } else {
            head.as_ref()
        };
        if existing.as_ref() != expected {
            return Err("Google Drive migration changed during sync; retrying".into());
        }
        let entry =
            drive_metadata_write(client, endpoints, folder, "manifest.json", existing, bytes)
                .await?;
        plan.snapshot
            .sync
            .metadata_entries
            .insert("manifest.json".into(), entry);
    }
    plan.snapshot.sync.sidecars = true;
    // Publish tombstones before deleting content; failed uploads leave other devices readable.
    for (name, expected) in deletions {
        if plan
            .snapshot
            .manifest
            .nodes
            .values()
            .any(|node| node.is_file() && file_name(node).ok().as_deref() == Some(&name))
        {
            continue;
        }
        if find_drive(client, endpoints, folder, metadata::SETTINGS, false).await? != published_head
        {
            return Err("Google Drive manifest changed during sync; retrying".into());
        }
        if find_drive(client, endpoints, &files_folder, &name, false)
            .await?
            .as_ref()
            == Some(&expected)
        {
            require_success(
                client
                    .request(
                        "Google Drive delete failed",
                        Method::DELETE,
                        endpoint(&endpoints.drive, &["files", &expected.id])?,
                        None,
                    )
                    .await?,
                "Google Drive delete failed",
            )
            .await?;
        }
    }
    if deletion_journal.exists() {
        std::fs::remove_file(&deletion_journal).map_err(|error| error.to_string())?;
        crate::repository_bootstrap::sync_directory(cache_dir)?;
    }
    if journal.exists() {
        std::fs::remove_file(&journal).map_err(|error| error.to_string())?;
        crate::repository_bootstrap::sync_directory(cache_dir)?;
    }
    Ok(())
}

async fn drive_unchanged(
    client: &RemoteClient,
    endpoints: &RemoteEndpoints,
    folder: &str,
    snapshot: &Snapshot,
) -> Result<bool, String> {
    let Some(head) = &snapshot.sync.head_revision else {
        return Ok(false);
    };
    if !snapshot.sync.sidecars {
        return Ok(false);
    }
    if find_drive(client, endpoints, folder, "manifest.json", false)
        .await?
        .as_ref()
        != snapshot.sync.metadata_entries.get("manifest.json")
    {
        return Ok(false);
    }
    let settings = find_drive(client, endpoints, folder, metadata::SETTINGS, false).await?;
    if settings
        .as_ref()
        .and_then(|entry| entry.head_revision_id.as_ref())
        != Some(head)
    {
        return Ok(false);
    }
    let files_folder = find_drive(client, endpoints, folder, "files", true).await?;
    let Some(files_folder) = files_folder else {
        return Ok(snapshot.sync.file_revisions.is_empty()
            && !snapshot
                .sync
                .metadata_entries
                .keys()
                .any(|path| metadata::is_metadata_path(path)));
    };
    let escaped = files_folder.id.replace('\\', "\\\\").replace('\'', "\\'");
    let query = format!("'{escaped}' in parents and trashed = false");
    let entries = download::list_drive(client, endpoints, &query, "1000").await?;
    let metadata_entries: HashMap<_, _> = entries
        .iter()
        .filter(|entry| entry.name.ends_with(metadata::SUFFIX))
        .map(|entry| (format!("files/{}", entry.name), entry))
        .collect();
    let known: HashMap<_, _> = snapshot
        .sync
        .metadata_entries
        .iter()
        .filter(|(path, _)| metadata::is_metadata_path(path))
        .collect();
    if metadata_entries.len() != known.len()
        || metadata_entries
            .iter()
            .any(|(path, entry)| known.get(path).copied() != Some(*entry))
    {
        return Ok(false);
    }
    for (id, node) in &snapshot.manifest.nodes {
        if !node.is_file() {
            continue;
        }
        let name = file_name(node)?;
        let Some(entry) = entries.iter().find(|entry| entry.name == name) else {
            // Lost from the remote at the last sync, and no device has put it back.
            if node.is_media()
                && !snapshot.files.contains_key(id)
                && !snapshot.sync.file_revisions.contains_key(id)
            {
                continue;
            }
            return Ok(false);
        };
        if Some(&entry.id) != snapshot.sync.file_ids.get(id)
            || entry.head_revision_id.is_none()
            || entry.head_revision_id != snapshot.sync.file_revisions.get(id).cloned().flatten()
        {
            return Ok(false);
        }
    }
    Ok(true)
}

async fn drive_write(
    client: &RemoteClient,
    endpoints: &RemoteEndpoints,
    parent: &str,
    name: &str,
    existing: Option<DriveEntry>,
    bytes: &[u8],
) -> Result<DriveEntry, String> {
    let id = match existing {
        Some(entry) => entry.id,
        None => client
            .json(
                "Google Drive file creation failed",
                Method::POST,
                endpoint(&endpoints.drive, &["files"])?,
                Some(json!({"name": name, "parents": [parent]})),
            )
            .await?["id"]
            .as_str()
            .ok_or("Google Drive file ID unavailable")?
            .to_owned(),
    };
    let mut url = endpoint(&endpoints.drive_upload, &["files", &id])?;
    url.query_pairs_mut()
        .append_pair("uploadType", "media")
        .append_pair("fields", "id,name,headRevisionId,appProperties");
    telemetry::current().add("http_request_count", 1);
    let response = client
        .client
        .patch(url)
        .bearer_auth(&client.token)
        .header("Content-Type", "application/octet-stream")
        .body(bytes.to_vec())
        .send()
        .await
        .map_err(|_| "Google Drive upload failed before receiving a response")?;
    let response = require_success(response, "Google Drive upload failed")
        .await?
        .bytes()
        .await
        .map_err(|_| "Google Drive upload response unreadable")?;
    serde_json::from_slice(&response).map_err(|_| "Google Drive upload revision unreadable".into())
}

async fn drive_bytes_match(
    client: &RemoteClient,
    endpoints: &RemoteEndpoints,
    entry: Option<&DriveEntry>,
    bytes: &[u8],
) -> Result<bool, String> {
    let Some(entry) = entry else {
        return Ok(false);
    };
    let mut url = endpoint(&endpoints.drive, &["files", &entry.id])?;
    url.query_pairs_mut().append_pair("alt", "media");
    let response = require_success(
        client
            .request(
                "Google Drive metadata download failed",
                Method::GET,
                url,
                None,
            )
            .await?,
        "Google Drive metadata download failed",
    )
    .await?;
    let remote = response
        .bytes()
        .await
        .map_err(|_| "Google Drive metadata download unreadable")?;
    Ok(remote.as_ref() == bytes)
}

async fn drive_metadata_write(
    client: &RemoteClient,
    endpoints: &RemoteEndpoints,
    parent: &str,
    name: &str,
    existing: Option<DriveEntry>,
    bytes: &[u8],
) -> Result<DriveEntry, String> {
    if existing.is_some() {
        return drive_write(client, endpoints, parent, name, existing, bytes).await;
    }
    // Creating metadata and media together prevents an interrupted create from exposing an empty sidecar.
    let boundary = uuid::Uuid::new_v4().to_string();
    let metadata = json!({"name": name, "parents": [parent]});
    let mut body = format!("--{boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n{metadata}\r\n--{boundary}\r\nContent-Type: application/json\r\n\r\n").into_bytes();
    body.extend_from_slice(bytes);
    body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());
    let mut url = endpoint(&endpoints.drive_upload, &["files"])?;
    url.query_pairs_mut()
        .append_pair("uploadType", "multipart")
        .append_pair("fields", "id,name,headRevisionId,appProperties");
    telemetry::current().add("http_request_count", 1);
    let response = client
        .client
        .post(url)
        .bearer_auth(&client.token)
        .header(
            "Content-Type",
            format!("multipart/related; boundary={boundary}"),
        )
        .body(body)
        .send()
        .await
        .map_err(|_| "Google Drive metadata upload failed before receiving a response")?;
    let bytes = require_success(response, "Google Drive metadata upload failed")
        .await?
        .bytes()
        .await
        .map_err(|_| "Google Drive metadata upload response unreadable")?;
    serde_json::from_slice(&bytes)
        .map_err(|_| "Google Drive metadata upload revision unreadable".into())
}
