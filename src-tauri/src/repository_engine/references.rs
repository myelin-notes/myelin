use super::{
    document::{self, Canvas},
    store::Store,
    Changes, DocumentNotification,
};
use crate::repository_metadata::Node;
use myelin_core::doc::LinkTarget;
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::{BTreeSet, HashSet};
use yrs::{Any, Array, Doc, Map, Out, ReadTxn, Transact, Xml, XmlElementRef, XmlFragment, XmlOut};

#[derive(Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ReferenceKind {
    Note,
    PageFrame,
}

fn renamed_title(title: &str, name: &str, kind: &ReferenceKind) -> String {
    let frame = document::frame_index(title);
    let name = name.replace('\\', "\\\\").replace('#', "\\#");
    match kind {
        ReferenceKind::Note => {
            let end = frame.unwrap_or(title.len());
            let start = title[..end].rfind('/').map_or(0, |index| index + 1);
            format!("{}{name}{}", &title[..start], &title[end..])
        }
        ReferenceKind::PageFrame => frame
            .map(|index| format!("{}#{name}", &title[..index]))
            .unwrap_or_else(|| title.into()),
    }
}

fn collect<T: ReadTxn>(
    txn: &T,
    node: XmlOut,
    target: &str,
    name: &str,
    kind: &ReferenceKind,
    rewrites: &mut Vec<(XmlElementRef, String)>,
) {
    let children: Vec<XmlOut> = match node {
        XmlOut::Element(element) if element.tag().as_ref() == "noteLink" => {
            let field = match kind {
                ReferenceKind::Note => "noteId",
                ReferenceKind::PageFrame => "pageFrameId",
            };
            if document::attribute(txn, &element, field).as_deref() != Some(target) {
                return;
            }
            if let Some(title) = document::attribute(txn, &element, "title") {
                let next = renamed_title(&title, name, kind);
                if next != title {
                    rewrites.push((element, next));
                }
            }
            return;
        }
        XmlOut::Element(element) => element.children(txn).collect(),
        XmlOut::Fragment(fragment) => fragment.children(txn).collect(),
        XmlOut::Text(_) => return,
    };
    for child in children {
        collect(txn, child, target, name, kind, rewrites);
    }
}

fn rewrite(canvas: &mut Canvas, target: &str, name: &str, kind: &ReferenceKind) -> usize {
    match canvas {
        Canvas::Legacy(doc) => rewrite_legacy(doc, target, name, kind),
        Canvas::V1(doc) => doc.change_links(|link| {
            let id = match kind {
                ReferenceKind::Note => &link.note_id,
                ReferenceKind::PageFrame => &link.page_frame_id,
            };
            (id.as_deref() == Some(target)).then(|| LinkTarget {
                title: renamed_title(&link.title, name, kind),
                ..link.clone()
            })
        }),
    }
}

fn rewrite_legacy(doc: &Doc, target: &str, name: &str, kind: &ReferenceKind) -> usize {
    let mut txn = doc.transact_mut();
    let mut rewrites = Vec::new();
    if let Some(elements) = txn.get_array("elements") {
        for value in elements.iter(&txn) {
            let Out::YMap(element) = value else { continue };
            if !matches!(element.get(&txn, "type"), Some(Out::Any(Any::Number(value))) if value == 3.0)
            {
                continue;
            }
            if let Some(Out::Any(Any::String(uuid))) = element.get(&txn, "uuid") {
                if let Some(fragment) = txn.get_xml_fragment(format!("pf-{uuid}")) {
                    collect(
                        &txn,
                        XmlOut::Fragment(fragment),
                        target,
                        name,
                        kind,
                        &mut rewrites,
                    );
                }
            }
        }
    }
    let count = rewrites.len();
    for (link, title) in rewrites {
        link.insert_attribute(&mut txn, "title", title);
    }
    count
}

/// The names of the canvases among `ids` that cannot be read. An edit across notes changes nothing
/// if there are any (P23).
pub(super) fn unreadable<'a>(
    state: &mut Store,
    ids: impl IntoIterator<Item = &'a String>,
) -> BTreeSet<String> {
    let mut names = BTreeSet::new();
    for id in ids {
        let node = state.manifest.node(id).filter(|node| node.is_canvas());
        if let Some(name) = node.map(|node| node.name.clone()) {
            if state.doc(id).is_err() {
                names.insert(name);
            }
        }
    }
    names
}

pub(super) fn rename(
    state: &mut Store,
    sources: Vec<String>,
    target: String,
    name: String,
    kind: ReferenceKind,
) -> Result<(Value, Changes), String> {
    let mut changes = Changes::default();
    let mut source_count = 0;
    let mut link_count = 0;
    let mut seen = HashSet::new();
    let mut updates = Vec::new();
    let unreadable = unreadable(state, &sources);
    if !unreadable.is_empty() {
        return Ok((json!({"unreadableNotes": unreadable}), changes));
    }
    for id in sources {
        if !seen.insert(id.clone()) || !state.manifest.node(&id).is_some_and(Node::is_canvas) {
            continue;
        }
        let before = document::vector(state.doc(&id)?);
        state.transaction_active = true;
        let count = rewrite(state.doc_mut(&id)?, &target, &name, &kind);
        if count == 0 {
            continue;
        }
        let (update, _) = document::diff(state.doc(&id)?, Some(&before))?;
        let lineage = document::lineage(state.doc(&id)?);
        let generation = state
            .sync
            .document_generations
            .entry(id.clone())
            .or_insert_with(|| uuid::Uuid::new_v4().to_string())
            .clone();
        state.touch_document(&id, true)?;
        updates.push((id.clone(), update.clone()));
        changes.changed.push(id.clone());
        changes.documents.push(DocumentNotification {
            node_id: id,
            bytes: update,
            source_session: None,
            origin: "local".into(),
            generation,
            lineage,
            replacement: false,
        });
        source_count += 1;
        link_count += count;
    }
    if updates.is_empty() {
        state.transaction_active = false;
    } else {
        state.commit_updates(updates)?;
    }
    changes.wake_remote = source_count > 0 && state.remote;
    Ok((
        json!({"sourceCount": source_count, "linkCount": link_count}),
        changes,
    ))
}
