use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::UNIX_EPOCH;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

use crate::repository_engine::{has_canvas_header, load_v1};
use myelin_core::extract::search_text;
use yrs::updates::decoder::Decode;
use yrs::{Any, Array, Doc, GetString, Map, Out, ReadTxn, Transact, Update, XmlFragment, XmlOut};

const SCHEMA_VERSION: u32 = 1;
const INDEX_DIR: &str = "NoteTextIndex";
const TYPE_TEXT: i64 = 1;
const TYPE_PAGE_FRAME: i64 = 3;
const TYPE_PDF: i64 = 4;
const TYPE_AUDIO: i64 = 7;
const TYPE_FLAG: i64 = 9;
static NEXT_TEMP: AtomicU64 = AtomicU64::new(0);

#[derive(Serialize, Deserialize)]
struct TextRecord {
    schema_version: u32,
    source_size: u64,
    source_modified_ns: u64,
    text: String,
}

// Separate from `TextRecord` so listing flags never parses a note's (possibly huge) text.
#[derive(Serialize, Deserialize)]
struct FlagRecord {
    schema_version: u32,
    source_size: u64,
    source_modified_ns: u64,
    flags: Vec<(String, String, String)>,
}

fn cache_path(app: &AppHandle, repo_id: &str, node_id: &str) -> Result<PathBuf, String> {
    for (label, value) in [("repo id", repo_id), ("node id", node_id)] {
        if value.is_empty()
            || !value
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.'))
        {
            return Err(format!("invalid {label}"));
        }
    }
    Ok(app
        .path()
        .app_cache_dir()
        .map_err(|error| error.to_string())?
        .join(INDEX_DIR)
        .join(repo_id)
        .join(format!("{node_id}.json")))
}

// Stamp and bytes come from one handle: saves replace notes by rename, so an open handle stays a
// consistent snapshot even if a save lands mid-read.
fn open_source(path: &Path) -> Result<(std::fs::File, (u64, u64)), String> {
    let file = std::fs::File::open(path).map_err(|error| error.to_string())?;
    let metadata = file.metadata().map_err(|error| error.to_string())?;
    let modified_ns = metadata
        .modified()
        .map_err(|error| error.to_string())?
        .duration_since(UNIX_EPOCH)
        .map_err(|error| error.to_string())?
        .as_nanos() as u64;
    Ok((file, (metadata.len(), modified_ns)))
}

fn read_all(mut file: std::fs::File) -> Result<Vec<u8>, String> {
    let mut bytes = Vec::new();
    std::io::Read::read_to_end(&mut file, &mut bytes).map_err(|error| error.to_string())?;
    Ok(bytes)
}

fn index_file_at(cache_file: &Path, source: &Path, force: bool) -> Result<String, String> {
    let text = note_text_at(cache_file, source, force)?;
    // Read on every index, not cached with the note's text: the canvas saves it after recognizing,
    // independently of note saves.
    let handwriting = read_handwriting(&handwriting_cache_path(cache_file.to_path_buf()));
    Ok(std::iter::once(text)
        .chain(
            handwriting
                .into_values()
                .map(|block| block.split_whitespace().collect::<Vec<_>>().join(" ")),
        )
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join("\n\n"))
}

fn note_text_at(cache_file: &Path, source: &Path, force: bool) -> Result<String, String> {
    let (file, stamp) = open_source(source)?;
    let old = std::fs::read(&cache_file)
        .ok()
        .and_then(|bytes| serde_json::from_slice::<TextRecord>(&bytes).ok())
        .filter(|record| record.schema_version == SCHEMA_VERSION);
    if !force {
        if let Some(record) = &old {
            if (record.source_size, record.source_modified_ns) == stamp {
                return Ok(record.text.clone());
            }
        }
    }

    let text = extract_text(&read_all(file)?)?;
    if old.as_ref().is_some_and(|record| {
        record.text == text && (record.source_size, record.source_modified_ns) == stamp
    }) {
        return Ok(text);
    }
    let record = TextRecord {
        schema_version: SCHEMA_VERSION,
        source_size: stamp.0,
        source_modified_ns: stamp.1,
        text: text.clone(),
    };
    write_atomic(
        cache_file,
        &serde_json::to_vec(&record).map_err(|error| error.to_string())?,
    )?;
    Ok(text)
}

fn write_atomic(path: &Path, bytes: &[u8]) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    }
    let temporary = path.with_extension(format!(
        "{}.{}.tmp",
        std::process::id(),
        NEXT_TEMP.fetch_add(1, Ordering::Relaxed)
    ));
    std::fs::write(&temporary, bytes).map_err(|error| error.to_string())?;
    std::fs::rename(&temporary, path).map_err(|error| error.to_string())
}

fn flags_cache_path(text_cache: PathBuf) -> PathBuf {
    text_cache.with_extension("flags.json")
}

fn handwriting_cache_path(text_cache: PathBuf) -> PathBuf {
    text_cache.with_extension("handwriting.json")
}

// Missing or unreadable reads as empty: it's a cache, and the canvas re-recognizes what's absent.
fn read_handwriting(path: &Path) -> HashMap<String, String> {
    std::fs::read(path)
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default()
}

/// Without a `cache_file` (the index hasn't started yet) the note is decoded every call.
fn flags_at(
    cache_file: Option<&Path>,
    source: &Path,
) -> Result<Vec<(String, String, String)>, String> {
    let (file, stamp) = open_source(source)?;
    if let Some(record) = cache_file
        .and_then(|path| std::fs::read(path).ok())
        .and_then(|bytes| serde_json::from_slice::<FlagRecord>(&bytes).ok())
        .filter(|record| {
            record.schema_version == SCHEMA_VERSION
                && (record.source_size, record.source_modified_ns) == stamp
        })
    {
        return Ok(record.flags);
    }
    let flags = extract_flags(&read_all(file)?)?;
    if let Some(cache_file) = cache_file {
        let record = FlagRecord {
            schema_version: SCHEMA_VERSION,
            source_size: stamp.0,
            source_modified_ns: stamp.1,
            flags: flags.clone(),
        };
        // Best-effort: an unwritable cache only costs the next call a decode.
        if let Ok(json) = serde_json::to_vec(&record) {
            let _ = write_atomic(cache_file, &json);
        }
    }
    Ok(flags)
}

fn index_file(
    app: AppHandle,
    repo_id: String,
    node_id: String,
    path: String,
    force: bool,
) -> Result<String, String> {
    let cache_file = cache_path(&app, &repo_id, &node_id)?;
    index_file_at(&cache_file, Path::new(&path), force)
}

fn value_i64(value: &Any) -> Option<i64> {
    match value {
        Any::BigInt(number) => Some(*number),
        Any::Number(number) => Some(*number as i64),
        _ => None,
    }
}

fn value_string(value: &Any) -> Option<&str> {
    match value {
        Any::String(text) => Some(text.as_ref()),
        _ => None,
    }
}

fn walk_xml<T: ReadTxn>(txn: &T, node: &XmlOut, output: &mut String) {
    match node {
        XmlOut::Element(element) => {
            if !output.is_empty() && !output.ends_with('\n') {
                output.push('\n');
            }
            for child in element.children(txn) {
                walk_xml(txn, &child, output);
            }
        }
        XmlOut::Text(text) => output.push_str(&text.get_string(txn)),
        XmlOut::Fragment(fragment) => {
            for child in fragment.children(txn) {
                walk_xml(txn, &child, output);
            }
        }
    }
}

fn extract_text(bytes: &[u8]) -> Result<String, String> {
    if bytes.is_empty() {
        return Ok(String::new());
    }
    if has_canvas_header(bytes) {
        return load_v1(bytes).map(|doc| search_text(&doc));
    }
    let doc = Doc::new();
    let update = Update::decode_v1(bytes).map_err(|error| error.to_string())?;
    doc.transact_mut()
        .apply_update(update)
        .map_err(|error| error.to_string())?;
    let elements = doc.get_or_insert_array("elements");
    let txn = doc.transact();
    let mut parts = Vec::new();
    for item in elements.iter(&txn) {
        let Out::YMap(element) = item else { continue };
        let kind = match element.get(&txn, "type") {
            Some(Out::Any(value)) => value_i64(&value),
            _ => None,
        };
        match kind {
            Some(TYPE_TEXT) => {
                if let Some(Out::Any(value)) = element.get(&txn, "text") {
                    if let Some(text) = value_string(&value) {
                        parts.push(text.to_owned());
                    }
                }
            }
            Some(TYPE_PAGE_FRAME) => {
                if let Some(Out::Any(value)) = element.get(&txn, "uuid") {
                    if let Some(uuid) = value_string(&value) {
                        if let Some(fragment) = txn.get_xml_fragment(format!("pf-{uuid}").as_str())
                        {
                            let mut text = String::new();
                            for child in fragment.children(&txn) {
                                walk_xml(&txn, &child, &mut text);
                            }
                            parts.push(text);
                        }
                    }
                }
            }
            // Written by the app after pdf.js extracts it; one string per original page.
            Some(TYPE_PDF) => {
                if let Some(Out::Any(Any::Array(pages))) = element.get(&txn, "pdfText") {
                    parts.extend(pages.iter().filter_map(value_string).map(str::to_owned));
                }
            }
            Some(TYPE_AUDIO) => {
                if let Some(Out::Any(Any::Array(segments))) =
                    element.get(&txn, "transcriptSegments")
                {
                    let text = segments
                        .iter()
                        .filter_map(|entry| match entry {
                            Any::Map(fields) => fields.get("text").and_then(value_string),
                            _ => None,
                        })
                        .collect::<Vec<_>>()
                        .join(" ");
                    parts.push(text);
                }
            }
            _ => {}
        }
    }
    Ok(parts
        .into_iter()
        .map(|part| part.split_whitespace().collect::<Vec<_>>().join(" "))
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join("\n\n"))
}

/// `(id, label, flag type id)` per flag.
fn extract_flags(bytes: &[u8]) -> Result<Vec<(String, String, String)>, String> {
    if bytes.is_empty() {
        return Ok(Vec::new());
    }
    if has_canvas_header(bytes) {
        let doc = load_v1(bytes)?;
        return Ok(doc
            .flag_blocks()
            .map(|(id, kind, label)| (id.to_string(), label.to_owned(), kind.to_owned()))
            .collect());
    }
    let doc = Doc::new();
    let update = Update::decode_v1(bytes).map_err(|error| error.to_string())?;
    doc.transact_mut()
        .apply_update(update)
        .map_err(|error| error.to_string())?;
    let elements = doc.get_or_insert_array("elements");
    let txn = doc.transact();
    let mut flags = Vec::new();
    for item in elements.iter(&txn) {
        let Out::YMap(element) = item else { continue };
        let field = |key: &str| match element.get(&txn, key) {
            Some(Out::Any(value)) => Some(value),
            _ => None,
        };
        if field("type").as_ref().and_then(value_i64) != Some(TYPE_FLAG) {
            continue;
        }
        let Some(id) = field("uuid")
            .as_ref()
            .and_then(value_string)
            .map(str::to_owned)
        else {
            continue;
        };
        let string = |key: &str| {
            field(key)
                .as_ref()
                .and_then(value_string)
                .unwrap_or_default()
                .to_owned()
        };
        flags.push((id, string("label"), string("flagTypeId")));
    }
    Ok(flags)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FlagSource {
    node_id: String,
    path: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteFlag {
    node_id: String,
    id: String,
    label: String,
    flag_type_id: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FlagListing {
    flags: Vec<NoteFlag>,
    /// Notes whose flags are unknown.
    unread_node_ids: Vec<String>,
}

fn list_flags(
    sources: Vec<FlagSource>,
    cache_file: impl Fn(&str) -> Option<PathBuf>,
) -> FlagListing {
    let mut listing = FlagListing {
        flags: Vec::new(),
        unread_node_ids: Vec::new(),
    };
    for source in sources {
        let path = Path::new(&source.path);
        // A legacy note without a file is an empty one.
        if path.extension().is_some_and(|kind| kind == "mcanvas") && !path.exists() {
            continue;
        }
        let Ok(flags) = flags_at(cache_file(&source.node_id).as_deref(), path) else {
            listing.unread_node_ids.push(source.node_id);
            continue;
        };
        let flags = flags.into_iter().map(|(id, label, flag_type_id)| NoteFlag {
            node_id: source.node_id.clone(),
            id,
            label,
            flag_type_id,
        });
        listing.flags.extend(flags);
    }
    listing
}

#[tauri::command]
pub async fn list_note_flags(
    app: AppHandle,
    repo_id: Option<String>,
    sources: Vec<FlagSource>,
) -> Result<FlagListing, String> {
    tauri::async_runtime::spawn_blocking(move || {
        list_flags(sources, |node_id| {
            let repo_id = repo_id.as_deref()?;
            cache_path(&app, repo_id, node_id)
                .ok()
                .map(flags_cache_path)
        })
    })
    .await
    .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn index_note_text(
    app: AppHandle,
    repo_id: String,
    node_id: String,
    path: String,
    force: bool,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || index_file(app, repo_id, node_id, path, force))
        .await
        .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn remove_note_text_index(
    app: AppHandle,
    repo_id: String,
    node_id: String,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let path = cache_path(&app, &repo_id, &node_id)?;
        for path in [
            flags_cache_path(path.clone()),
            handwriting_cache_path(path.clone()),
            path,
        ] {
            match std::fs::remove_file(path) {
                Ok(()) => {}
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
                Err(error) => return Err(error.to_string()),
            }
        }
        Ok(())
    })
    .await
    .map_err(|error| error.to_string())?
}

/// Recognized handwriting saved on this device by the canvas, keyed by its block key.
#[tauri::command]
pub async fn read_handwriting_text(
    app: AppHandle,
    repo_id: String,
    node_id: String,
) -> Result<HashMap<String, String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        Ok(read_handwriting(&handwriting_cache_path(cache_path(
            &app, &repo_id, &node_id,
        )?)))
    })
    .await
    .map_err(|error| error.to_string())?
}

/// Replaces the note's saved handwriting with `texts`.
#[tauri::command]
pub async fn write_handwriting_text(
    app: AppHandle,
    repo_id: String,
    node_id: String,
    texts: HashMap<String, String>,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let path = handwriting_cache_path(cache_path(&app, &repo_id, &node_id)?);
        write_atomic(
            &path,
            &serde_json::to_vec(&texts).map_err(|error| error.to_string())?,
        )
    })
    .await
    .map_err(|error| error.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use yrs::{Array, Map, MapPrelim, StateVector};

    #[test]
    fn extracts_canvas_text_and_transcripts() {
        let doc = Doc::new();
        let elements = doc.get_or_insert_array("elements");
        let fragment = doc.get_or_insert_xml_fragment("pf-frame");
        let mut txn = doc.transact_mut();
        let text = elements.push_back(&mut txn, MapPrelim::default());
        text.insert(&mut txn, "type", TYPE_TEXT);
        text.insert(&mut txn, "text", "standalone zebra");
        let frame = elements.push_back(&mut txn, MapPrelim::default());
        frame.insert(&mut txn, "type", TYPE_PAGE_FRAME);
        frame.insert(&mut txn, "uuid", "frame");
        let audio = elements.push_back(&mut txn, MapPrelim::default());
        audio.insert(&mut txn, "type", TYPE_AUDIO);
        audio.insert(
            &mut txn,
            "transcriptSegments",
            Any::Array(
                vec![Any::Map(std::sync::Arc::new(
                    std::collections::HashMap::from([(
                        "text".into(),
                        Any::String("spoken otter".into()),
                    )]),
                ))]
                .into(),
            ),
        );
        let pdf = elements.push_back(&mut txn, MapPrelim::default());
        pdf.insert(&mut txn, "type", TYPE_PDF);
        pdf.insert(
            &mut txn,
            "pdfText",
            Any::Array(vec![Any::String("pdf heron".into())].into()),
        );
        fragment.push_back(&mut txn, yrs::XmlTextPrelim::new("page frame fox"));
        let bytes = txn.encode_state_as_update_v1(&StateVector::default());
        drop(txn);
        let result = extract_text(&bytes).unwrap();
        assert!(result.contains("standalone zebra"));
        assert!(result.contains("page frame fox"));
        assert!(result.contains("spoken otter"));
        assert!(result.contains("pdf heron"));
    }

    #[test]
    fn extracts_flags_only() {
        let doc = Doc::new();
        let elements = doc.get_or_insert_array("elements");
        let mut txn = doc.transact_mut();
        let text = elements.push_back(&mut txn, MapPrelim::default());
        text.insert(&mut txn, "type", TYPE_TEXT);
        text.insert(&mut txn, "uuid", "text");
        let named = elements.push_back(&mut txn, MapPrelim::default());
        named.insert(&mut txn, "type", 9.0);
        named.insert(&mut txn, "uuid", "named");
        named.insert(&mut txn, "label", "Lecture 4 · p.12");
        named.insert(&mut txn, "flagTypeId", "todo");
        let unnamed = elements.push_back(&mut txn, MapPrelim::default());
        unnamed.insert(&mut txn, "type", 9.0);
        unnamed.insert(&mut txn, "uuid", "unnamed");
        let bytes = txn.encode_state_as_update_v1(&StateVector::default());
        drop(txn);
        assert_eq!(
            extract_flags(&bytes).unwrap(),
            vec![
                (
                    "named".to_owned(),
                    "Lecture 4 · p.12".to_owned(),
                    "todo".to_owned()
                ),
                ("unnamed".to_owned(), String::new(), String::new()),
            ]
        );
    }

    fn flag_note(flag_type_id: &str) -> Vec<u8> {
        let doc = Doc::new();
        let elements = doc.get_or_insert_array("elements");
        let mut txn = doc.transact_mut();
        let flag = elements.push_back(&mut txn, MapPrelim::default());
        flag.insert(&mut txn, "type", 9.0);
        flag.insert(&mut txn, "uuid", "flag");
        flag.insert(&mut txn, "flagTypeId", flag_type_id);
        txn.encode_state_as_update_v1(&StateVector::default())
    }

    #[test]
    fn a_flag_listing_says_which_notes_it_could_not_read() {
        let dir =
            std::env::temp_dir().join(format!("myelin-flag-listing-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("good.myelin"), flag_note("todo")).unwrap();
        std::fs::write(dir.join("damaged.myelin"), b"MYELIN\x01\x01damaged").unwrap();
        let sources = [
            "good.myelin",
            "damaged.myelin",
            "gone.myelin",
            "empty.mcanvas",
        ]
        .map(|name| FlagSource {
            node_id: name.into(),
            path: dir.join(name).to_string_lossy().into_owned(),
        });

        let listing = list_flags(sources.into(), |_| None);

        assert_eq!(listing.flags.len(), 1);
        assert_eq!(listing.unread_node_ids, ["damaged.myelin", "gone.myelin"]);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn serves_cached_flags_until_the_note_is_saved() {
        let dir =
            std::env::temp_dir().join(format!("myelin-flag-cache-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let source = dir.join("note.mcanvas");
        let cache = dir.join("note.flags.json");
        std::fs::write(&source, flag_note("todo")).unwrap();
        let todo = vec![("flag".to_owned(), String::new(), "todo".to_owned())];
        assert_eq!(flags_at(Some(&cache), &source).unwrap(), todo);

        // A hit must not decode the note, so a planted record is served verbatim.
        let mut record: FlagRecord =
            serde_json::from_slice(&std::fs::read(&cache).unwrap()).unwrap();
        record.flags.clear();
        std::fs::write(&cache, serde_json::to_vec(&record).unwrap()).unwrap();
        assert!(flags_at(Some(&cache), &source).unwrap().is_empty());

        std::fs::write(&source, flag_note("review-later")).unwrap();
        assert_eq!(
            flags_at(Some(&cache), &source).unwrap()[0].2,
            "review-later"
        );
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn reuses_unchanged_cache_and_rewrites_after_a_save() {
        let dir =
            std::env::temp_dir().join(format!("myelin-note-index-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let source = dir.join("note.mcanvas");
        let cache = dir.join("cache.json");
        std::fs::write(&source, []).unwrap();

        assert_eq!(index_file_at(&cache, &source, false).unwrap(), "");
        let before = std::fs::read(&cache).unwrap();
        assert_eq!(index_file_at(&cache, &source, false).unwrap(), "");
        assert_eq!(std::fs::read(&cache).unwrap(), before);

        let doc = Doc::new();
        let elements = doc.get_or_insert_array("elements");
        let mut txn = doc.transact_mut();
        let text = elements.push_back(&mut txn, MapPrelim::default());
        text.insert(&mut txn, "type", TYPE_TEXT);
        text.insert(&mut txn, "text", "new fox");
        let bytes = txn.encode_state_as_update_v1(&StateVector::default());
        std::fs::write(&source, bytes).unwrap();
        assert_eq!(index_file_at(&cache, &source, true).unwrap(), "new fox");
        assert_ne!(std::fs::read(&cache).unwrap(), before);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn includes_handwriting_saved_after_the_note_was_indexed() {
        let dir = std::env::temp_dir().join(format!(
            "myelin-note-index-handwriting-test-{}",
            std::process::id()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let source = dir.join("note.mcanvas");
        let cache = dir.join("note.json");
        std::fs::write(&source, []).unwrap();
        assert_eq!(index_file_at(&cache, &source, false).unwrap(), "");

        std::fs::write(
            dir.join("note.handwriting.json"),
            r#"{"a:2":"Hello\nJosh","b:2":""}"#,
        )
        .unwrap();
        assert_eq!(index_file_at(&cache, &source, false).unwrap(), "Hello Josh");
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_note_from_a_newer_version_is_an_error_rather_than_an_empty_index() {
        let bytes = b"MYELIN\x02\x01\0\0";
        assert!(extract_text(bytes).is_err());
        assert!(extract_flags(bytes).is_err());
    }

    #[test]
    fn stamp_matches_bytes_when_a_save_replaces_the_note_mid_read() {
        let dir = std::env::temp_dir().join(format!(
            "myelin-note-index-race-test-{}",
            std::process::id()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let source = dir.join("note.mcanvas");
        std::fs::write(&source, b"old").unwrap();

        let (file, stamp) = open_source(&source).unwrap();
        let replacement = dir.join("note.tmp");
        std::fs::write(&replacement, b"newer bytes").unwrap();
        std::fs::rename(&replacement, &source).unwrap();

        assert_eq!(read_all(file).unwrap(), b"old");
        assert_eq!(stamp.0, 3);
        std::fs::remove_dir_all(dir).unwrap();
    }
}
