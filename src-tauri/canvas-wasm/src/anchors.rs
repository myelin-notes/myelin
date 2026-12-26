use myelin_core::{
    anchor::{Hang, TextSpot},
    block::Id,
    doc::{Document, ElementHandle},
};
use serde::{Deserialize, Serialize};
use wasm_bindgen::prelude::*;

use crate::{
    Canvas,
    edits::{element, refused},
    pages::{Place, byte_at, cell_block, node, utf16_len},
    parse_id,
};

/// Where in a page's text an element hangs. `node` is the number of nodes at the end of the page.
#[derive(Serialize, Deserialize)]
struct Spot {
    #[serde(flatten)]
    place: Place,
    /// UTF-16 offset in the text of that block; without one it hangs from the node.
    #[serde(skip_serializing_if = "Option::is_none")]
    at: Option<usize>,
    /// How far the line is below the top of the node, in page units.
    #[serde(default)]
    drop: f32,
}

#[derive(Serialize)]
struct PageSlot {
    id: Id,
    #[serde(flatten)]
    spot: Spot,
    /// The height it keeps free in the text.
    gap: Option<f32>,
    /// Elements with the same one share a gap.
    shared: Option<Id>,
    /// The origin last given to `setOrigins`.
    origin: Option<f32>,
}

fn hang(doc: &Document, page: Id, spot: &Spot) -> Option<Hang> {
    let Place {
        node: index, cell, ..
    } = spot.place;
    let Some(at) = spot.at else {
        return Some(index.into());
    };
    let at = if cell.is_some() {
        let block = cell_block(doc, page, spot.place)?;
        block.start + byte_at(&block.text, at)?
    } else {
        byte_at(&node(doc, page, index)?.text, at)?
    };
    Some(Hang {
        node: index,
        spot: Some(TextSpot {
            cell: cell.map(|[row, column]| (row, column)),
            at,
            drop: spot.drop,
        }),
    })
}

fn spot_of(doc: &Document, page: Id, index: usize, spot: Option<TextSpot>) -> Spot {
    let mut place = Place {
        node: index,
        cell: spot.and_then(|s| s.cell).map(|(row, column)| [row, column]),
        block: 0,
    };
    let at = spot.and_then(|spot| {
        if place.cell.is_none() {
            return Some(utf16_len(node(doc, page, index)?.text.get(..spot.at)?));
        }
        loop {
            let block = cell_block(doc, page, place)?;
            if spot.at <= block.start + block.text.len() {
                return Some(utf16_len(block.text.get(..spot.at - block.start)?));
            }
            place.block += 1;
        }
    });
    Spot {
        place,
        at,
        drop: spot.map_or(0., |s| s.drop),
    }
}

/// Elements attached to a page or a PDF. They keep their place in the world when they are attached or let go.
#[wasm_bindgen]
impl Canvas {
    /// What is attached to a page, as JSON. See `PageSlot` in the editor package.
    #[wasm_bindgen(js_name = pageSlots)]
    pub fn page_slots(&self, page: &str) -> Result<String, JsError> {
        let Some(page) = parse_id(page) else {
            return Ok("[]".into());
        };
        let slots = self.doc.page_slots(page).into_iter().map(|s| PageSlot {
            id: s.id,
            spot: spot_of(&self.doc, page, s.node, s.spot),
            gap: s.gap,
            shared: s.shared,
            origin: self.doc.origins().get(&s.id).map(|o| o[1]),
        });
        serde_json::to_string(&slots.collect::<Vec<_>>()).map_err(crate::error)
    }

    /// Hangs an element in a page's text. `origin` is what its height counts from, in page units: the top
    /// of its gap when it makes space, else the top of the node. False when it or the page is locked.
    #[wasm_bindgen(js_name = anchorToPage)]
    pub fn anchor_to_page(
        &mut self,
        id: &str,
        page: &str,
        spot: &str,
        origin: f32,
        makes_space: bool,
    ) -> Result<bool, JsError> {
        let spot: Spot = serde_json::from_str(spot).map_err(crate::error)?;
        let anchored = parse_id(page).and_then(|page| {
            let hang = hang(&self.doc, page, &spot)?;
            let element = element(&self.doc, id)?;
            self.doc
                .anchor(&element, page, hang, [0., origin], makes_space)
        });
        Ok(anchored.is_some())
    }

    /// Attaches an element to a page of a PDF. False when it or the PDF is locked.
    #[wasm_bindgen(js_name = anchorToPdf)]
    pub fn anchor_to_pdf(&mut self, id: &str, pdf: &str, page: &str) -> bool {
        let (Some(element), Some(pdf), Some(page)) =
            (element(&self.doc, id), parse_id(pdf), parse_id(page))
        else {
            return false;
        };
        match element {
            ElementHandle::Block(id) => self.doc.anchor_block_to_pdf(id, pdf, page),
            _ => self.doc.anchor_ink_to_pdf(&element, pdf, page).is_some(),
        }
    }

    /// Returns the ids that stay attached because they are locked.
    pub fn unanchor(&mut self, ids: Vec<String>) -> Vec<String> {
        refused(ids, |id| {
            let element = element(&self.doc, id);
            element
                .is_some_and(|e| self.doc.anchored(&e).is_none() || self.doc.unanchor(&e).is_some())
        })
    }

    /// Tells where the layout puts what the elements' heights count from, in page units. Not stored.
    #[wasm_bindgen(js_name = setOrigins)]
    pub fn set_origins(&mut self, ids: Vec<String>, origins: &[f32]) {
        let origins: Vec<_> = (ids.iter().zip(origins))
            .filter_map(|(id, y)| Some((parse_id(id)?, [0., *y])))
            .collect();
        self.doc.set_origins(&origins);
    }
}
