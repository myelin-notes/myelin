use std::collections::HashMap;

use myelin_core::{
    block::Id,
    doc::{Document, ElementHandle},
    extract::media_references,
};
use wasm_bindgen::prelude::*;

use crate::{Canvas, edits::element, error, parse_id};

/// Copied elements travel as a canvas of their own.
#[wasm_bindgen]
impl Canvas {
    /// `cards` are the ids of blocks shown elsewhere than they are stored, and `rects` where, as x, y,
    /// width and height each. Nothing when there is nothing to copy.
    pub fn copy(&self, ids: Vec<String>, cards: Vec<String>, rects: &[f32]) -> Option<Vec<u8>> {
        let elements: Vec<_> = ids.iter().filter_map(|id| element(&self.doc, id)).collect();
        let shown: HashMap<Id, [f32; 4]> = (cards.iter().zip(rects.as_chunks::<4>().0))
            .filter_map(|(id, rect)| Some((parse_id(id)?, *rect)))
            .collect();
        let clip = self.doc.copy_elements(&elements, &shown);
        let mut copy = Document::new();
        let layer = copy.add_layer();
        let pasted = copy.paste_elements(&clip, layer, [0.; 2]);
        (!pasted.is_empty()).then(|| copy.encode())
    }

    /// Adds what `copy` returned on top of a layer, moved by `dx` and `dy`, as one undo step. Returns
    /// the new ids; ink that came with its page is not among them.
    pub fn paste(
        &mut self,
        layer: &str,
        copy: &[u8],
        dx: f32,
        dy: f32,
    ) -> Result<Vec<String>, JsError> {
        let copy = Document::load(copy).map_err(error)?;
        let elements: Vec<_> = (copy.layers().iter())
            .flat_map(|l| {
                let strokes =
                    (0..l.strokes()).map(|index| ElementHandle::Stroke { layer: l.id, index });
                let blocks = copy.blocks(l.id).iter().map(|b| ElementHandle::Block(b.id));
                strokes.chain(blocks)
            })
            .collect();
        let clip = copy.copy_elements(&elements, &HashMap::new());
        let Some(layer) = parse_id(layer) else {
            return Ok(Vec::new());
        };
        let pasted = self.doc.paste_elements(&clip, layer, [dx, dy]);
        let id = |e: &ElementHandle| match *e {
            ElementHandle::Block(id) | ElementHandle::Ink { id, .. } => Some(id),
            ElementHandle::Stroke { layer, index } => self.doc.stroke_id(layer, index),
        };
        Ok(pasted
            .iter()
            .filter_map(id)
            .map(|id| id.to_string())
            .collect())
    }
}

/// SHA-256 names of the media a canvas refers to.
#[wasm_bindgen(js_name = mediaReferences)]
pub fn references(canvas: &[u8]) -> Result<Vec<String>, JsError> {
    let found = media_references(canvas).map_err(error)?;
    Ok(found.into_iter().collect())
}
