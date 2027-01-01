//! The local library's folder. Versions up to 0.4.7 kept that library directly in the app data
//! folder, among the app's own files, and `resolve` moves it out of there.
use super::{create_contained, io_error, reject_symlink, sync_directory, valid_component};
use crate::{
    repository_engine::store::atomic_write,
    repository_metadata::{self as metadata, Manifest},
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    collections::HashSet,
    fs, io,
    path::{Path, PathBuf},
};

const MOVE: &str = ".local-move";
const RECORD: &str = "record.json";
const TREE: &str = "library";
const LOCK: &str = ".local.lock";

/// What a library holds outside `files`, apart from numbered recovery copies.
const OWNED: [&str; 13] = [
    "manifest.json",
    "manifest.legacy.json",
    metadata::SETTINGS,
    "outbox.json",
    "outbox.json.sync-status.json",
    ".before-version-1",
    ".converting",
    ".native-journal.json",
    ".native-media-unused.json",
    ".native-recovery-error",
    ".native-sync.json",
    ".native-updates",
    "files",
];

/// What opening a library writes even when nobody has put anything in it.
const BOOKKEEPING: [&str; 5] = [
    "manifest.json",
    metadata::SETTINGS,
    "outbox.json",
    ".native-media-unused.json",
    ".native-sync.json",
];

/// Written before the first entry moves, so an interrupted move can be told from two libraries.
#[derive(Serialize, Deserialize)]
struct Record {
    version: u32,
    entries: Vec<String>,
}

/// The local library's folder, once anything an older version left in `app_data` is in it.
/// Must run before anything opens or creates the library.
pub(crate) fn resolve(app_data: &Path) -> Result<PathBuf, String> {
    let repositories = create_contained(app_data, &["repositories"])?;
    let app_data = repositories
        .parent()
        .ok_or("Invalid repository cache path")?;
    let _lock = lock(&repositories)?;
    let local = repositories.join("local");
    let moving = repositories.join(MOVE);
    reject_symlink(&local)?;
    reject_symlink(&moving)?;
    if moving.exists() {
        if let Some(record) = read_record(&moving)? {
            return finish(app_data, &moving, &local, &record);
        }
        discard_unstarted(&moving)?;
    }

    let entries = owned_entries(app_data)?;
    if entries.is_empty() {
        return Ok(local);
    }
    if local.exists() {
        // A version from before the move, run again after it, leaves an empty library behind.
        if is_vacant(app_data, &entries)? {
            return Ok(local);
        }
        if !is_vacant(&local, &owned_entries(&local)?)? {
            return Err(conflict(app_data, &local));
        }
    }
    reject_old_format(app_data, &entries)?;
    if local.exists() && fs::remove_dir(&local).is_err() {
        let aside = format!(".local-empty-{}", uuid::Uuid::new_v4());
        fs::rename(&local, repositories.join(aside)).map_err(io_error)?;
    }

    fs::create_dir_all(moving.join(TREE).join("files")).map_err(io_error)?;
    sync_directory(&moving.join(TREE))?;
    sync_directory(&moving)?;
    let record = Record {
        version: 1,
        entries,
    };
    atomic_write(
        &moving.join(RECORD),
        &serde_json::to_vec(&record).map_err(|error| error.to_string())?,
    )?;
    sync_directory(&repositories)?;
    finish(app_data, &moving, &local, &record)
}

// Two instances of the app may start together.
fn lock(repositories: &Path) -> Result<fs::File, String> {
    let path = repositories.join(LOCK);
    reject_symlink(&path)?;
    let file = fs::OpenOptions::new()
        .create(true)
        .truncate(false)
        .write(true)
        .open(path)
        .map_err(io_error)?;
    match file.lock() {
        // Android, where the app only ever runs once.
        Err(error) if error.kind() == io::ErrorKind::Unsupported => {}
        result => result.map_err(io_error)?,
    }
    Ok(file)
}

fn read_record(moving: &Path) -> Result<Option<Record>, String> {
    let path = moving.join(RECORD);
    reject_symlink(&path)?;
    let bytes = match fs::read(&path) {
        Ok(bytes) => bytes,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(io_error(error)),
    };
    let unreadable = || {
        format!(
            "Moving the local library was interrupted and {} cannot be read. Nothing was deleted: \
             the notes are in that folder and in the app data folder.",
            path.display()
        )
    };
    let record: Record = serde_json::from_slice(&bytes).map_err(|_| unreadable())?;
    let safe = |entry: &String| {
        let name = entry.strip_prefix("files/").unwrap_or(entry);
        valid_component(name) && (name != entry.as_str() || is_owned(name))
    };
    if record.version != 1 || !record.entries.iter().all(safe) {
        return Err(unreadable());
    }
    Ok(Some(record))
}

/// Removes what was prepared before the record was written, when nothing had moved yet.
fn discard_unstarted(moving: &Path) -> Result<(), String> {
    for folder in [moving.join(TREE).join("files"), moving.join(TREE)] {
        match fs::remove_dir(folder) {
            Err(error) if error.kind() != io::ErrorKind::NotFound => return Err(io_error(error)),
            _ => {}
        }
    }
    fs::remove_dir_all(moving).map_err(io_error)
}

fn finish(
    app_data: &Path,
    moving: &Path,
    local: &Path,
    record: &Record,
) -> Result<PathBuf, String> {
    let tree = moving.join(TREE);
    reject_symlink(&tree)?;
    if tree.exists() {
        if local.exists() {
            return Err(conflict(&tree, local));
        }
        reject_symlink(&app_data.join("files"))?;
        reject_symlink(&tree.join("files"))?;
        // Renames need no space and never leave a file half written.
        for entry in &record.entries {
            let (from, to) = (app_data.join(entry), tree.join(entry));
            match (is_present(&from)?, is_present(&to)?) {
                (true, false) => fs::rename(&from, &to).map_err(io_error)?,
                (false, true) => {}
                (true, true) => return Err(conflict(app_data, &tree)),
                (false, false) => {
                    return Err(format!(
                        "Moving the local library stopped: {entry} is neither in {} nor in {}",
                        app_data.display(),
                        tree.display()
                    ));
                }
            }
        }
        sync_directory(&tree.join("files"))?;
        sync_directory(&tree)?;
        if app_data.join("files").exists() {
            sync_directory(&app_data.join("files"))?;
        }
        sync_directory(app_data)?;

        for entry in &record.entries {
            if !is_present(&tree.join(entry))? {
                return Err(format!("Moving the local library lost track of {entry}"));
            }
        }
        // An older version that ran in between may have written more.
        if !is_vacant(app_data, &owned_entries(app_data)?)? {
            return Err(conflict(app_data, &tree));
        }
        fs::rename(&tree, local).map_err(io_error)?;
        sync_directory(local.parent().ok_or("Invalid repository cache path")?)?;
    } else if !local.exists() {
        return Err(format!(
            "The local library is missing, although {} says it was moved",
            moving.join(RECORD).display()
        ));
    }
    fs::remove_dir_all(moving).map_err(io_error)?;
    // Android keeps files of its own there.
    #[cfg(not(target_os = "android"))]
    let _ = fs::remove_dir(app_data.join("files"));
    Ok(local.to_owned())
}

fn is_present(path: &Path) -> Result<bool, String> {
    match path.symlink_metadata() {
        Ok(_) => Ok(true),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(false),
        Err(error) => Err(io_error(error)),
    }
}

fn conflict(one: &Path, other: &Path) -> String {
    format!(
        "There are two local libraries, in {} and in {}. Neither was changed. Move the one you do \
         not want to another place, then open Myelin again.",
        one.display(),
        other.display()
    )
}

/// Whether `name` is a library's, when found next to `manifest.json`.
fn is_owned(name: &str) -> bool {
    let written = name
        .strip_prefix('.')
        .and_then(|name| name.strip_suffix(".native.tmp"));
    OWNED.contains(&written.unwrap_or(name))
        || (name.ends_with(".json")
            && (name.starts_with("outbox.corrupt.") || name.starts_with("metadata.corrupt.")))
}

fn names(folder: &Path) -> Result<Vec<String>, String> {
    let entries = match fs::read_dir(folder) {
        Ok(entries) => entries,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => return Err(io_error(error)),
    };
    let mut names = Vec::new();
    for entry in entries {
        // One that is not UTF-8 is not ours.
        if let Ok(name) = entry.map_err(io_error)?.file_name().into_string() {
            names.push(name);
        }
    }
    names.sort();
    Ok(names)
}

/// Everything below `root` that belongs to a library. `files` itself is not listed: on Android it
/// is also where the system and other libraries keep theirs.
fn owned_entries(root: &Path) -> Result<Vec<String>, String> {
    let mut entries = Vec::new();
    let mut ids = HashSet::new();
    for name in names(root)? {
        if !is_owned(&name) {
            continue;
        }
        reject_symlink(&root.join(&name))?;
        if name.starts_with("metadata.corrupt.") {
            let id = name
                .split_once(".files_")
                .and_then(|(_, record)| record.strip_suffix(".meta.json.json"));
            ids.extend(id.map(str::to_owned));
        }
        if name != "files" {
            entries.push(name);
        }
    }
    ids.extend(journaled_ids(root));

    let files = names(&root.join("files"))?;
    ids.extend(
        (files.iter())
            .filter_map(|name| name.strip_suffix(metadata::SUFFIX))
            .map(str::to_owned),
    );
    let belongs = |name: &str| {
        let staged = [".journal.tmp", ".native.tmp", ".import.tmp"];
        name.ends_with(".myelin")
            || name.ends_with(".media")
            || (name.starts_with('.') && staged.iter().any(|end| name.ends_with(end)))
            || (name.match_indices('.')).any(|(dot, _)| ids.contains(&name[..dot]))
    };
    entries.extend(
        (files.iter())
            .filter(|name| valid_component(name) && belongs(name))
            .map(|name| format!("files/{name}")),
    );
    Ok(entries)
}

// Of files whose metadata is still only in the journal.
fn journaled_ids(root: &Path) -> Vec<String> {
    let journal: Value = fs::read(root.join(".native-journal.json"))
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default();
    (journal["metadata"].as_array().into_iter().flatten())
        .filter_map(|write| write["name"].as_str()?.strip_prefix("files/"))
        .filter_map(|name| name.strip_suffix(metadata::SUFFIX))
        .map(str::to_owned)
        .collect()
}

/// Whether opening the library is all that ever happened to it.
fn is_vacant(root: &Path, entries: &[String]) -> Result<bool, String> {
    if !(entries.iter()).all(|entry| BOOKKEEPING.contains(&entry.as_str())) {
        return Ok(false);
    }
    if old_manifest(root) {
        return Ok(false);
    }
    let settings = match fs::read(root.join(metadata::SETTINGS)) {
        Ok(settings) => settings,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(true),
        Err(error) => return Err(io_error(error)),
    };
    let Ok(mut settings) = serde_json::from_slice::<Manifest>(&settings) else {
        return Ok(false);
    };
    metadata::normalize(&mut settings);
    let empty = metadata::empty_manifest();
    Ok(settings.colors == empty.colors
        && settings.tag_registry == empty.tag_registry
        && settings.pen_presets == empty.pen_presets
        && settings.flag_types == empty.flag_types)
}

/// Whether `manifest.json` still lists the notes itself, as it did before sidecars.
fn old_manifest(root: &Path) -> bool {
    let manifest: Value = fs::read(root.join("manifest.json"))
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default();
    manifest["version"]
        .as_u64()
        .is_none_or(|version| version < 4)
        && (manifest["nodes"].as_object()).is_some_and(|nodes| !nodes.is_empty())
}

// This version cannot read such a manifest and would write the marker over it, which loses every
// name and folder.
fn reject_old_format(root: &Path, entries: &[String]) -> Result<(), String> {
    let sidecars = entries
        .iter()
        .any(|entry| metadata::is_metadata_path(entry));
    if old_manifest(root) && !sidecars {
        return Err(format!(
            "The local library in {} was last used by an old version of Myelin. Open it once in \
             Myelin 0.3.7, then in this version. It was not changed.",
            root.display()
        ));
    }
    Ok(())
}
