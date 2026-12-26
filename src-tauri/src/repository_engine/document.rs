use serde_json::{json, Value};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc,
};
use yrs::{
    updates::{decoder::Decode, encoder::Encode},
    Any, Array, Doc, Map, Out, ReadTxn, StateVector, Text, Transact, Update, Xml, XmlElementRef,
    XmlFragment, XmlOut,
};

pub(crate) const CANVAS_V1_ERROR: &str =
    "This note uses canvas version 1, which this version of Myelin cannot open yet";

/// Any `MYELIN` header, whatever the version bytes: such a file is never legacy Yjs.
pub(crate) fn has_canvas_header(bytes: &[u8]) -> bool {
    bytes.starts_with(b"MYELIN")
}

pub(super) fn decode(bytes: &[u8]) -> Result<Doc, String> {
    let doc = Doc::new();
    apply(&doc, bytes)?;
    Ok(doc)
}

pub(super) fn apply(doc: &Doc, bytes: &[u8]) -> Result<bool, String> {
    if has_canvas_header(bytes) {
        return Err(CANVAS_V1_ERROR.into());
    }
    let pending = pending_state(doc);
    let changed = Arc::new(AtomicBool::new(false));
    let observed = changed.clone();
    let _subscription = doc
        .observe_update_v1(move |_, _| observed.store(true, Ordering::Relaxed))
        .map_err(|_| "Yjs update observer unavailable")?;
    if !bytes.is_empty() {
        doc.transact_mut()
            .apply_update(Update::decode_v1(bytes).map_err(|_| "Invalid Yjs document update")?)
            .map_err(|_| "Could not apply Yjs document update")?;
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

pub(super) fn vector(doc: &Doc) -> Vec<u8> {
    doc.transact().state_vector().encode_v1()
}

pub(super) fn bytes(doc: &Doc) -> Vec<u8> {
    doc.transact()
        .encode_state_as_update_v1(&StateVector::default())
}

pub(super) fn diff(doc: &Doc, vector: Option<&[u8]>) -> Result<(Vec<u8>, Vec<u8>), String> {
    let vector = match vector {
        Some(bytes) => StateVector::decode_v1(bytes).map_err(|_| "Invalid Yjs state vector")?,
        None => StateVector::default(),
    };
    let txn = doc.transact();
    Ok((
        txn.encode_state_as_update_v1(&vector),
        txn.state_vector().encode_v1(),
    ))
}

pub(super) fn merge(remote: &[u8], local: &[u8]) -> Result<Vec<u8>, String> {
    let doc = decode(remote)?;
    apply(&doc, local)?;
    Ok(bytes(&doc))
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

pub(super) fn links(doc: &Doc) -> Vec<Value> {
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
