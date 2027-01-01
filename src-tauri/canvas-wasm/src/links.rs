use std::collections::HashMap;

use myelin_core::{doc::LinkTarget, extract};
use serde_json::json;
use wasm_bindgen::prelude::*;

use crate::{Canvas, error};

#[wasm_bindgen]
impl Canvas {
    /// The note links in pages as JSON; see `StoredNoteLink` in the editor package.
    #[wasm_bindgen(js_name = noteLinks)]
    pub fn note_links(&self) -> String {
        let links = extract::note_links(&self.doc).into_iter().map(|link| {
            json!({
                "targetId": link.note_id, "pageFrameId": link.page_frame_id,
                "title": link.title, "snippet": link.snippet
            })
        });
        serde_json::Value::from_iter(links).to_string()
    }

    /// Points links at other notes. `ids` is JSON with the new note id by link title, null for none.
    #[wasm_bindgen(js_name = relinkNotes)]
    pub fn relink_notes(&mut self, ids: &str) -> Result<(), JsError> {
        let ids: HashMap<String, Option<String>> = serde_json::from_str(ids).map_err(error)?;
        self.doc.change_links(|link| {
            let note_id = ids.get(&link.title)?.clone();
            Some(LinkTarget {
                title: link.title.clone(),
                page_frame_id: link.page_frame_id.clone().filter(|_| note_id.is_some()),
                note_id,
            })
        });
        Ok(())
    }
}
