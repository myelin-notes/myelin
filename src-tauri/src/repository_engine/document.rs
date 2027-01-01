use crate::repository_metadata::{Node, CANVAS_FILE_TYPE};
use myelin_core::{
    doc::{Document, Lineage, Relation},
    extract,
};
use serde_json::{json, Value};
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc,
};
use yrs::{
    updates::{decoder::Decode, encoder::Encode},
    Any, Array, Doc, Map, Out, ReadTxn, StateVector, Text, Transact, Update, Xml, XmlElementRef,
    XmlFragment, XmlOut,
};

pub(crate) const FORMAT_MISMATCH: &str =
    "This note is stored in another format than this change to it";
pub(crate) const FORMAT_UNKNOWN: &str =
    "This note was written by a newer version of Myelin, or its file is damaged";
/// Merging such documents would show everything twice, as when each was converted on its own.
pub(crate) const OTHER_HISTORY: &str = "This note was replaced by one that does not continue it";
pub(super) const REPLACED: &str = "Native document replaced";
pub(crate) const FILE_MISSING: &str = "This note's file is missing from this device";

/// Every version 1 payload carries the version 1 header, single updates included, so it can never
/// be mistaken for a legacy one: yrs would merge the two without an error.
pub(crate) enum Canvas {
    Legacy(Doc),
    V1(Box<Document>),
}

/// Any `MYELIN` header, whatever the version bytes: such a file is never legacy Yjs.
pub(crate) fn has_canvas_header(bytes: &[u8]) -> bool {
    bytes.starts_with(b"MYELIN")
}

// A panic while the store is locked would make the whole repository unusable.
fn contained<T, E>(action: impl FnOnce() -> Result<T, E>) -> Result<T, String> {
    match catch_unwind(AssertUnwindSafe(action)) {
        Ok(Ok(value)) => Ok(value),
        _ => Err(FORMAT_UNKNOWN.into()),
    }
}

pub(crate) fn load_v1(bytes: &[u8]) -> Result<Document, String> {
    contained(|| Document::load(bytes))
}

/// A new note. Its layer is what tells `relation` that every later copy began here.
pub(super) fn empty_v1() -> Canvas {
    let mut doc = Document::new();
    doc.add_layer();
    Canvas::V1(Box::new(doc))
}

pub(super) fn decode(bytes: &[u8]) -> Result<Canvas, String> {
    if has_canvas_header(bytes) {
        return Ok(Canvas::V1(Box::new(load_v1(bytes)?)));
    }
    let doc = Doc::new();
    apply_legacy(&doc, bytes)?;
    Ok(Canvas::Legacy(doc))
}

// Lets the legacy tests look into documents they know to be legacy.
#[cfg(test)]
impl std::ops::Deref for Canvas {
    type Target = Doc;

    fn deref(&self) -> &Doc {
        match self {
            Self::Legacy(doc) => doc,
            Self::V1(_) => panic!("not a legacy document"),
        }
    }
}

/// `decode` for a new note, which has no bytes yet.
pub(super) fn decode_new(node: &Node, bytes: &[u8]) -> Result<Canvas, String> {
    if bytes.is_empty() && node.file_type.as_deref() == Some(CANVAS_FILE_TYPE) {
        return Ok(empty_v1());
    }
    if node.file_type.as_deref() == Some(CANVAS_FILE_TYPE) && !has_canvas_header(bytes) {
        return Err(FORMAT_MISMATCH.into());
    }
    decode(bytes)
}

/// Whether `bytes` changed the document or is kept until something it builds on arrives.
pub(super) fn apply(canvas: &mut Canvas, bytes: &[u8]) -> Result<bool, String> {
    if bytes.is_empty() {
        return Ok(false);
    }
    match canvas {
        Canvas::V1(doc) if has_canvas_header(bytes) => contained(|| doc.apply_snapshot(bytes)),
        Canvas::Legacy(doc) if !has_canvas_header(bytes) => apply_legacy(doc, bytes),
        _ => Err(FORMAT_MISMATCH.into()),
    }
}

pub(super) const UNREADABLE: &str = "The document data is damaged";

fn apply_legacy(doc: &Doc, bytes: &[u8]) -> Result<bool, String> {
    let pending = pending_state(doc);
    let changed = Arc::new(AtomicBool::new(false));
    let observed = changed.clone();
    let _subscription = doc
        .observe_update_v1(move |_, _| observed.store(true, Ordering::Relaxed))
        .map_err(|_| "Document update observer unavailable")?;
    if !bytes.is_empty() {
        doc.transact_mut()
            .apply_update(Update::decode_v1(bytes).map_err(|_| UNREADABLE)?)
            .map_err(|_| UNREADABLE)?;
    }
    Ok(changed.load(Ordering::Relaxed) || pending != pending_state(doc))
}

fn pending_state(doc: &Doc) -> (Option<Vec<u8>>, Option<yrs::IdSet>) {
    let txn = doc.transact();
    (
        txn.store()
            .pending_update()
            .map(|pending| pending.update.encode_v1()),
        txn.store().pending_ds().cloned(),
    )
}

pub(super) fn vector(canvas: &Canvas) -> Vec<u8> {
    match canvas {
        Canvas::Legacy(doc) => doc.transact().state_vector().encode_v1(),
        Canvas::V1(doc) => doc.state_vector(),
    }
}

pub(super) fn bytes(canvas: &Canvas) -> Vec<u8> {
    match canvas {
        Canvas::Legacy(doc) => doc
            .transact()
            .encode_state_as_update_v1(&StateVector::default()),
        Canvas::V1(doc) => doc.encode(),
    }
}

pub(super) fn diff(canvas: &Canvas, vector: Option<&[u8]>) -> Result<(Vec<u8>, Vec<u8>), String> {
    let doc = match (canvas, vector) {
        (Canvas::Legacy(doc), _) => doc,
        (Canvas::V1(_), None) => return Ok((bytes(canvas), self::vector(canvas))),
        (Canvas::V1(doc), Some(vector)) => {
            let update = [Document::FORMAT.as_slice(), &doc.update_since(vector)].concat();
            return Ok((update, doc.state_vector()));
        }
    };
    let vector = match vector {
        Some(bytes) => StateVector::decode_v1(bytes).map_err(|_| "Invalid document state")?,
        None => StateVector::default(),
    };
    let txn = doc.transact();
    Ok((
        txn.encode_state_as_update_v1(&vector),
        txn.state_vector().encode_v1(),
    ))
}

/// `None` for a legacy document.
pub(super) fn lineage(canvas: &Canvas) -> Option<Lineage> {
    match canvas {
        Canvas::V1(doc) => Some(doc.lineage()),
        Canvas::Legacy(_) => None,
    }
}

/// What `a` is to `b`. Legacy documents are always the same: nothing but conversion makes a second
/// one of the same note.
pub(super) fn relation(a: &Canvas, b: &Canvas) -> Relation {
    match (lineage(a), lineage(b)) {
        (Some(a), Some(b)) => a.relation(&b),
        _ => Relation::Same,
    }
}

/// Makes `canvas` take the place of `current` on every device, instead of merging with it. `current`
/// is `None` when it cannot be read.
pub(super) fn restore_over(canvas: &mut Canvas, current: Option<&Canvas>) -> Result<(), String> {
    let Canvas::V1(doc) = canvas else {
        return Ok(());
    };
    let current = current.and_then(lineage).unwrap_or_default();
    contained(|| doc.restore_over(&current))
}

/// The document `local` makes of `remote`, and whether it took its place, as a restored one does.
/// Either side may be empty, meaning there is no such file yet.
pub(super) fn merge(remote: &[u8], local: &[u8]) -> Result<(Canvas, bool), String> {
    if remote.is_empty() {
        return Ok((decode(local)?, false));
    }
    let mut canvas = decode(remote)?;
    if has_canvas_header(remote) && has_canvas_header(local) {
        let ours = decode(local)?;
        match relation(&ours, &canvas) {
            Relation::Same => {}
            Relation::Newer => return Ok((ours, true)),
            Relation::Older | Relation::Unrelated => return Err(OTHER_HISTORY.into()),
        }
    }
    apply(&mut canvas, local)?;
    Ok((canvas, false))
}

/// Hashes of the media a stored file or update points at. An error means it could not be fully
/// read, so the caller cannot conclude that anything is unreferenced.
pub(super) fn media_references(bytes: &[u8]) -> Result<Vec<String>, String> {
    if has_canvas_header(bytes) {
        return contained(|| extract::media_references(bytes))
            .map(|found| found.into_iter().collect());
    }
    super::media::references(bytes).map_err(|_| "Repository document is unreadable".into())
}

fn xml_text<T: ReadTxn>(txn: &T, node: &XmlOut) -> String {
    match node {
        XmlOut::Text(text) => text
            .diff(txn, |_| ())
            .into_iter()
            .filter_map(|part| match part.insert {
                Out::Any(Any::String(value)) => Some(value.to_string()),
                _ => None,
            })
            .collect(),
        XmlOut::Element(element) if matches!(element.tag().as_ref(), "hardBreak" | "mention") => {
            " ".into()
        }
        XmlOut::Element(element) if element.tag().as_ref() == "noteLink" => {
            attribute(txn, element, "title").map_or_else(String::new, |title| link_label(&title))
        }
        XmlOut::Element(element) => element
            .children(txn)
            .map(|child| xml_text(txn, &child))
            .collect(),
        XmlOut::Fragment(fragment) => fragment
            .children(txn)
            .map(|child| xml_text(txn, &child))
            .collect(),
    }
}

fn snippet(text: String) -> String {
    let text = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if text.chars().count() <= 180 {
        return text;
    }
    let mut short: String = text.chars().take(177).collect();
    short = short.trim_end().into();
    if let Some(boundary) = short.rfind(' ').filter(|index| *index > 126) {
        short.truncate(boundary);
    }
    format!("{short}...")
}

pub(super) fn attribute<T: ReadTxn>(
    txn: &T,
    element: &XmlElementRef,
    name: &str,
) -> Option<String> {
    match element.get_attribute(txn, name) {
        Some(Out::Any(Any::String(value))) if !value.is_empty() => Some(value.to_string()),
        _ => None,
    }
}

/// Byte index of the unescaped `#` that starts the page-frame part of a link title.
pub(super) fn frame_index(title: &str) -> Option<usize> {
    let mut escaped = false;
    title.char_indices().find_map(|(index, ch)| {
        if escaped {
            escaped = false;
        } else if ch == '\\' {
            escaped = true;
        } else if ch == '#' {
            return Some(index);
        }
        None
    })
}

fn unescape(text: &str) -> String {
    let mut out = String::new();
    let mut chars = text.chars();
    while let Some(ch) = chars.next() {
        out.push(if ch == '\\' {
            chars.next().unwrap_or(ch)
        } else {
            ch
        });
    }
    out
}

// Mirrors `noteLinkLabel` in packages/editor/src/page-frame/note-link/label.ts.
fn link_label(title: &str) -> String {
    if let Some((_, alias)) = title.rsplit_once('|') {
        if !alias.trim().is_empty() {
            return alias.trim().into();
        }
    }
    match frame_index(title) {
        Some(index) => format!(
            "{} › {}",
            unescape(&title[..index]),
            unescape(&title[index + 1..])
        ),
        None => unescape(title),
    }
}

fn walk_links<T: ReadTxn>(txn: &T, node: &XmlOut, links: &mut Vec<Value>) {
    let children: Vec<XmlOut> = match node {
        XmlOut::Element(element) => element.children(txn).collect(),
        XmlOut::Fragment(fragment) => fragment.children(txn).collect(),
        XmlOut::Text(_) => return,
    };
    let mut context = None;
    for child in children {
        match &child {
            XmlOut::Element(link) if link.tag().as_ref() == "noteLink" => {
                let Some(title) = attribute(txn, link, "title") else {
                    continue;
                };
                let context = context.get_or_insert_with(|| snippet(xml_text(txn, node)));
                links.push(json!({
                    "targetId": attribute(txn, link, "noteId"),
                    "pageFrameId": attribute(txn, link, "pageFrameId"),
                    "title": title, "snippet": context
                }));
            }
            _ => walk_links(txn, &child, links),
        }
    }
}

pub(super) fn links(canvas: &Canvas) -> Vec<Value> {
    let doc = match canvas {
        Canvas::Legacy(doc) => doc,
        Canvas::V1(doc) => {
            return extract::note_links(doc)
                .into_iter()
                .map(|link| {
                    json!({
                        "targetId": link.note_id, "pageFrameId": link.page_frame_id,
                        "title": link.title, "snippet": link.snippet
                    })
                })
                .collect()
        }
    };
    let txn = doc.transact();
    let mut links = Vec::new();
    if let Some(elements) = txn.get_array("elements") {
        for value in elements.iter(&txn) {
            let Out::YMap(element) = value else {
                continue;
            };
            let is_frame = matches!(element.get(&txn, "type"), Some(Out::Any(Any::Number(value))) if value == 3.0);
            if !is_frame {
                continue;
            }
            if let Some(Out::Any(Any::String(uuid))) = element.get(&txn, "uuid") {
                if let Some(fragment) = txn.get_xml_fragment(format!("pf-{uuid}").as_str()) {
                    walk_links(&txn, &XmlOut::Fragment(fragment), &mut links);
                }
            }
        }
    }
    links
}
