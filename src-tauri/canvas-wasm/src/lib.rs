mod anchors;
mod blocks;
mod changes;
mod clipboard;
mod edits;
mod links;
mod outline;
mod pages;
mod pen;

use std::sync::{Arc, Mutex};

use myelin_core::{block::Id, doc::Document};
use wasm_bindgen::prelude::*;

/// The webview's copy of an open canvas. The native process holds the saved one.
#[wasm_bindgen]
pub struct Canvas {
    doc: Document,
    unsent: Arc<Mutex<Vec<Vec<u8>>>>,
    seen: changes::Seen,
    pages: pages::SeenPages,
}

#[wasm_bindgen]
impl Canvas {
    /// `peer` is this device's stored id. A missing `snapshot` starts an empty canvas.
    #[wasm_bindgen(constructor)]
    pub fn new(snapshot: Option<Vec<u8>>, peer: &str) -> Result<Canvas, JsError> {
        let mut doc = match snapshot {
            Some(bytes) => Document::load(&bytes).map_err(error)?,
            None => Document::new(),
        };
        doc.set_peer_id(peer);
        doc.enable_canvas_history();
        let unsent = Arc::new(Mutex::new(Vec::new()));
        let sink = unsent.clone();
        doc.watch_updates(move |update| sink.lock().unwrap().push(update));
        Ok(Canvas {
            doc,
            unsent,
            seen: Default::default(),
            pages: Default::default(),
        })
    }

    pub fn encode(&self) -> Vec<u8> {
        self.doc.encode()
    }

    #[wasm_bindgen(js_name = stateVector)]
    pub fn state_vector(&self) -> Vec<u8> {
        self.doc.state_vector()
    }

    /// How many local edits `takeUpdate` would return.
    #[wasm_bindgen(js_name = unsentEdits)]
    pub fn unsent_edits(&self) -> usize {
        self.unsent.lock().unwrap().len()
    }

    /// Local edits since the last call as one update, so a command reaches disk and peers whole.
    /// Updates carry the header of the format, like whole canvases do.
    #[wasm_bindgen(js_name = takeUpdate)]
    pub fn take_update(&mut self) -> Result<Option<Vec<u8>>, JsError> {
        let mut updates = std::mem::take(&mut *self.unsent.lock().unwrap());
        let update = match updates.len() {
            0 => return Ok(None),
            1 => updates.remove(0),
            _ => Document::merge_updates(&updates).map_err(error)?,
        };
        Ok(Some([Document::FORMAT.as_slice(), &update].concat()))
    }

    /// Takes an update or a whole canvas. Fails when it has another format or is damaged.
    #[wasm_bindgen(js_name = applyRemote)]
    pub fn apply_remote(&mut self, update: &[u8]) -> Result<(), JsError> {
        self.doc.apply_snapshot(update).map(|_| ()).map_err(error)
    }

    /// What changed since the last call as JSON, or nothing. The first call describes the whole canvas.
    /// See `CanvasChange` in the editor package.
    #[wasm_bindgen(js_name = takeChange)]
    pub fn take_change(&mut self) -> Option<String> {
        self.seen.diff(&self.doc).map(|change| change.to_string())
    }

    #[wasm_bindgen(js_name = addLayer)]
    pub fn add_layer(&mut self) -> String {
        self.doc.add_layer().to_string()
    }

    #[wasm_bindgen(js_name = layerIds)]
    pub fn layer_ids(&self) -> Vec<String> {
        self.doc.layers().iter().map(|l| l.id.to_string()).collect()
    }

    /// Ends the current undo step.
    #[wasm_bindgen(js_name = undoBoundary)]
    pub fn undo_boundary(&mut self) {
        self.doc.canvas_undo_boundary();
    }
}

fn parse_id(id: &str) -> Option<Id> {
    id.parse().ok()
}

fn error(error: impl std::fmt::Display) -> JsError {
    JsError::new(&error.to_string())
}
