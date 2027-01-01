use myelin_core::{
    anchor::{BlockAnchor, BlockAnchorTarget},
    block::{BlockKind, Id},
    doc::{
        CanvasColorMode, CanvasPattern, CanvasStyleEdit, CanvasTile, Document, ElementHandle,
        HistoryResult, LayerId, PaintRun,
    },
    eraser::{self, EraserMode},
    transform::{Affine, Transform},
};
use serde_json::Value;
use wasm_bindgen::prelude::*;

use crate::{Canvas, parse_id};

#[wasm_bindgen]
pub enum UndoResult {
    Applied,
    Empty,
    /// The step would change something that is locked now, so nothing happened.
    Locked,
}

/// Every edit by id returns the ids it left alone, because they are locked or no longer exist.
/// Each is one undo step together with what follows it, until `undoBoundary`.
#[wasm_bindgen]
impl Canvas {
    pub fn undo(&mut self, redo: bool) -> UndoResult {
        match self.doc.replay_canvas_history(redo) {
            HistoryResult::Applied => UndoResult::Applied,
            HistoryResult::Empty => UndoResult::Empty,
            HistoryResult::Locked(_) => UndoResult::Locked,
        }
    }

    #[wasm_bindgen(js_name = isLocked)]
    pub fn is_locked(&self, id: &str) -> bool {
        element(&self.doc, id).is_some_and(|e| self.doc.is_locked(&e))
    }

    #[wasm_bindgen(js_name = setLocked)]
    pub fn set_locked(&mut self, ids: Vec<String>, locked: bool) -> Vec<String> {
        refused(ids, |id| {
            let element = element(&self.doc, id);
            element.is_some_and(|e| self.doc.set_locked(&e, locked))
        })
    }

    /// Deleting a page or PDF deletes what is attached to it. If any of that is locked, all of it stays.
    pub fn remove(&mut self, ids: Vec<String>) -> Vec<String> {
        let picked = Picked::new(&self.doc, &ids);
        let mut blocks = Vec::new();
        for &id in &picked.blocks {
            let attached = attached(&self.doc, id, None);
            if attached.iter().any(|e| self.doc.is_locked(e)) {
                continue;
            }
            blocks.push(id);
            blocks.extend(attached.iter().filter_map(|e| match e {
                ElementHandle::Block(child) => Some(*child),
                _ => None,
            }));
        }
        for (layer, indices) in &picked.strokes {
            self.doc.replace_strokes(*layer, indices, &[]);
        }
        self.doc.remove_inks(&picked.ink);
        self.doc.remove_blocks(&blocks);
        refused(ids, |id| element(&self.doc, id).is_none())
    }

    /// Takes a page out of a PDF and deletes what is attached to it. False when any of that is locked.
    #[wasm_bindgen(js_name = removePdfPage)]
    pub fn remove_pdf_page(&mut self, id: &str, page: &str) -> bool {
        let (Some(id), Some(page)) = (parse_id(id), parse_id(page)) else {
            return false;
        };
        let last = self.doc.pdf_pages(id).is_none_or(|pages| pages.len() < 2);
        let attached = attached(&self.doc, id, Some(page));
        let locked = |e: &ElementHandle| self.doc.is_locked(e);
        if last || locked(&ElementHandle::Block(id)) || attached.iter().any(locked) {
            return false;
        }
        let (mut blocks, mut ink) = (Vec::new(), Vec::new());
        for e in attached {
            match e {
                ElementHandle::Block(id) => blocks.push(id),
                ElementHandle::Ink { page, id } => ink.push((page, id)),
                ElementHandle::Stroke { .. } => {}
            }
        }
        self.doc.remove_inks(&ink);
        self.doc.remove_blocks(&blocks);
        self.doc.remove_pdf_page(id, page)
    }

    /// Moves strokes and attached ink. Strokes only move by whole sixteenths; the caller has to round.
    #[wasm_bindgen(js_name = moveInk)]
    pub fn move_ink(&mut self, ids: Vec<String>, dx: f32, dy: f32) -> Vec<String> {
        let by = Transform::new([dx, dy], [1.; 2], 0.).and_then(|t| t.around([0.; 2]));
        let Some(by) = by else {
            return Vec::new();
        };
        self.edit_ink(ids, |doc, picked| {
            for (layer, indices) in &picked.strokes {
                doc.translate_strokes(*layer, indices, [dx, dy]);
            }
            doc.transform_ink(&picked.ink, by);
        })
    }

    /// Takes each stroke or attached ink from one pose to another, given as ten numbers per id: x, y,
    /// scale x, scale y and radians of the first, then of the second.
    #[wasm_bindgen(js_name = poseInk)]
    pub fn pose_ink(&mut self, ids: Vec<String>, poses: &[f32]) -> Vec<String> {
        // Resizing or turning a selection gives every stroke the same map up to rounding, and one edit
        // for all of them is much cheaper than one each.
        let mut groups: Vec<(Affine, Vec<String>)> = Vec::new();
        let mut refused = Vec::new();
        for (id, pose) in ids.into_iter().zip(poses.as_chunks::<10>().0) {
            let Some(map) = between_poses(pose) else {
                refused.push(id);
                continue;
            };
            match groups.last_mut() {
                Some((shared, ids)) if alike(*shared, map) => ids.push(id),
                _ => groups.push((map, vec![id])),
            }
        }
        for (map, ids) in groups {
            refused.extend(self.edit_ink(ids, |doc, picked| {
                for (layer, indices) in &picked.strokes {
                    doc.transform_strokes(*layer, indices, map);
                }
                doc.transform_ink(&picked.ink, map);
            }));
        }
        refused
    }

    /// Gives the ink one rendered width, in world units.
    #[wasm_bindgen(js_name = setInkThickness)]
    pub fn set_ink_thickness(&mut self, ids: Vec<String>, thickness: f32) {
        let ink: Vec<_> = ids.iter().filter_map(|id| element(&self.doc, id)).collect();
        self.doc.set_ink_thickness(&ink, thickness);
    }

    /// The rendered width in world units; nothing for ink without a pen's width.
    #[wasm_bindgen(js_name = inkThickness)]
    pub fn ink_thickness(&self, id: &str) -> Option<f32> {
        self.doc.ink_thickness(&element(&self.doc, id)?)
    }

    /// `circles` is x, y and radius in world units, repeated. `precise` cuts strokes and shapes at the
    /// circles' edges instead of deleting whatever they touch.
    pub fn erase(&mut self, circles: &[f32], precise: bool) {
        let circles: Vec<_> = (circles.as_chunks::<3>().0.iter())
            .map(|&[x, y, r]| ([x, y], r))
            .collect();
        let mode = if precise {
            EraserMode::Precise
        } else {
            EraserMode::Stroke
        };
        eraser::erase(&mut self.doc, &circles, mode);
    }

    /// `rgba` is 0xRRGGBBAA; without one the ink takes the theme's colour.
    #[wasm_bindgen(js_name = recolorInk)]
    pub fn recolor_ink(&mut self, ids: Vec<String>, rgba: Option<u32>) -> Vec<String> {
        self.edit_ink(ids, |doc, picked| {
            let color = rgba.map_or(0, |c| doc.declare_color(c.to_be_bytes()));
            for (layer, indices) in &picked.strokes {
                doc.recolor_strokes(*layer, indices, color);
            }
            for &(page, id) in &picked.ink {
                doc.recolor_ink(page, id, color);
            }
        })
    }

    /// One field of the canvas's look, named as in `CanvasChange.style`. A null value goes back to this
    /// device's setting. Outside undo.
    #[wasm_bindgen(js_name = setStyle)]
    pub fn set_style(&mut self, field: &str, value: &str) -> bool {
        style_edit(field, value).is_some_and(|edit| self.doc.edit_canvas_style(edit))
    }

    /// One step up or down within each layer.
    pub fn reorder(&mut self, ids: Vec<String>, higher: bool) {
        let mut layers: Vec<(LayerId, Vec<ElementHandle>)> = Vec::new();
        for e in ids.iter().filter_map(|id| element(&self.doc, id)) {
            let Some(layer) = layer_of(&self.doc, &e) else {
                continue;
            };
            match layers.iter_mut().find(|l| l.0 == layer) {
                Some(l) => l.1.push(e),
                None => layers.push((layer, vec![e])),
            }
        }
        for (layer, elements) in layers {
            self.doc.reorder(layer, &elements, higher);
        }
    }
}

impl Canvas {
    fn edit_ink(
        &mut self,
        ids: Vec<String>,
        edit: impl FnOnce(&mut Document, &Picked),
    ) -> Vec<String> {
        let refused = refused(ids.clone(), |id| {
            element(&self.doc, id)
                .is_some_and(|e| !matches!(e, ElementHandle::Block(_)) && !self.doc.is_locked(&e))
        });
        let picked = Picked::new(&self.doc, &ids);
        edit(&mut self.doc, &picked);
        refused
    }
}

fn style_edit(field: &str, value: &str) -> Option<CanvasStyleEdit> {
    let value: Value = serde_json::from_str(value).ok()?;
    let text = value.as_str();
    if !value.is_null() && text.is_none() && field != "tile" {
        return None;
    }
    let mode = || match text {
        Some(name) => CanvasColorMode::parse(name).map(Some),
        None => Some(None),
    };
    Some(match field {
        "pattern" => CanvasStyleEdit::Pattern(match text {
            Some(name) => Some(CanvasPattern::parse(name)?),
            None => None,
        }),
        "backgroundMode" => CanvasStyleEdit::BackgroundMode(mode()?),
        "background" => CanvasStyleEdit::Background(text.map(Into::into)),
        "patternMode" => CanvasStyleEdit::PatternMode(mode()?),
        "patternColor" => CanvasStyleEdit::PatternColor(text.map(Into::into)),
        "tile" => CanvasStyleEdit::Tile(match &value {
            Value::Null => None,
            Value::Object(tile) => {
                let side = |i: usize| Some(tile.get("size")?.get(i)?.as_f64()? as f32);
                Some(Some(CanvasTile {
                    blob: tile.get("blob")?.as_str()?.into(),
                    world_size: [side(0)?, side(1)?],
                }))
            }
            _ => Some(None),
        }),
        _ => return None,
    })
}

/// Elements grouped the way core edits them. Stroke indices only hold until the next edit.
#[derive(Default)]
struct Picked {
    strokes: Vec<(LayerId, Vec<u32>)>,
    ink: Vec<(Id, Id)>,
    blocks: Vec<Id>,
}

impl Picked {
    fn new(doc: &Document, ids: &[String]) -> Self {
        let mut picked = Self::default();
        for e in ids.iter().filter_map(|id| element(doc, id)) {
            match e {
                ElementHandle::Block(id) => picked.blocks.push(id),
                ElementHandle::Ink { page, id } => picked.ink.push((page, id)),
                ElementHandle::Stroke { layer, index } => {
                    match picked.strokes.iter_mut().find(|s| s.0 == layer) {
                        Some(s) => s.1.push(index),
                        None => picked.strokes.push((layer, vec![index])),
                    }
                }
            }
        }
        for (_, indices) in &mut picked.strokes {
            indices.sort_unstable();
            indices.dedup();
        }
        picked
    }
}

fn between_poses(pose: &[f32; 10]) -> Option<Affine> {
    let map = |[x, y, sx, sy, radians]: [f32; 5]| {
        // The transform's own placing gives no map for a pose that moves nothing.
        let place = Transform::new([0.; 2], [sx, sy], radians)?;
        let shift = Affine::between([0., 0., 1., 1.], [x, y, 1., 1.]);
        Some(place.around([0.; 2]).map_or(shift, |p| p.then(shift)))
    };
    let (from, to) = (pose.first_chunk::<5>()?, pose.last_chunk::<5>()?);
    Some(map(*from)?.inverse()?.then(map(*to)?))
}

fn alike(a: Affine, b: Affine) -> bool {
    let near = |a: f32, b: f32, of: f32| (a - b).abs() <= 1e-5 * of.max(1.);
    let (p, q) = (a.apply([0.; 2]), b.apply([0.; 2]));
    let linear = (a.linear().into_iter()).zip(b.linear());
    linear.into_iter().all(|(a, b)| near(a, b, a.abs()))
        && (0..2).all(|i| near(p[i], q[i], p[i].abs()))
}

pub(crate) fn pdf_page_of(anchor: &BlockAnchor) -> Option<Id> {
    match &anchor.target {
        BlockAnchorTarget::Pdf(target) => Some(target.page),
        _ => None,
    }
}

pub(crate) fn refused(mut ids: Vec<String>, mut done: impl FnMut(&str) -> bool) -> Vec<String> {
    ids.retain(|id| !done(id));
    ids
}

pub(crate) fn element(doc: &Document, id: &str) -> Option<ElementHandle> {
    let id = parse_id(id)?;
    if doc.find_block(id).is_some() {
        return Some(ElementHandle::Block(id));
    }
    let stroke = doc.layers().iter().find_map(|l| {
        let index = l.stroke_index(id)?;
        Some(ElementHandle::Stroke { layer: l.id, index })
    });
    stroke
        .or_else(|| {
            doc.layers().iter().find_map(|l| {
                l.paint_order().iter().find_map(|run| match run {
                    PaintRun::Ink(page, ids) if ids.contains(&id) => {
                        Some(ElementHandle::Ink { page: *page, id })
                    }
                    _ => None,
                })
            })
        })
        .or_else(|| {
            let ink = doc.fallback_ink().into_iter().find(|ink| ink.id == id)?;
            Some(ElementHandle::Ink { page: ink.page, id })
        })
}

fn layer_of(doc: &Document, element: &ElementHandle) -> Option<LayerId> {
    match *element {
        ElementHandle::Block(id) => Some(doc.find_block(id)?.0),
        ElementHandle::Stroke { layer, .. } => Some(layer),
        ElementHandle::Ink { page, id } => doc
            .layers()
            .iter()
            .find(|l| {
                l.paint_order().iter().any(
                    |run| matches!(run, PaintRun::Ink(at, ids) if *at == page && ids.contains(&id)),
                )
            })
            .map(|l| l.id),
    }
}

/// What is attached to a page or a PDF, or only to one page of a PDF.
fn attached(doc: &Document, frame: Id, pdf_page: Option<Id>) -> Vec<ElementHandle> {
    let Some((_, block)) = doc.find_block(frame) else {
        return Vec::new();
    };
    let ink: Vec<Id> = match &block.kind {
        BlockKind::Page(page) => page.ink.iter().map(|ink| ink.id).collect(),
        BlockKind::Pdf { .. } => {
            let ink = doc.pdf_ink();
            let on_page = |id| pdf_page.is_none() || doc.pdf_ink_target(frame, id) == pdf_page;
            ink.iter()
                .filter(|i| i.page == frame && on_page(i.id))
                .map(|i| i.id)
                .collect()
        }
        _ => return Vec::new(),
    };
    let ink = ink
        .into_iter()
        .map(|id| ElementHandle::Ink { page: frame, id });
    let blocks = doc.layers().iter().flat_map(|l| doc.blocks(l.id));
    blocks
        .filter(|b| {
            b.anchor.as_ref().is_some_and(|a| {
                a.frame == frame && (pdf_page.is_none() || pdf_page_of(a) == pdf_page)
            })
        })
        .map(|b| ElementHandle::Block(b.id))
        .chain(ink)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use myelin_core::{
        block::Page,
        node::{Kind, NodeData},
        stroke,
    };

    /// A page with a flag and a stroke attached to it, and one free stroke.
    fn canvas() -> (Canvas, [String; 4]) {
        let mut canvas = Canvas::new(None, "a").ok().unwrap();
        let doc = &mut canvas.doc;
        let layer = doc.add_layer();
        let page = BlockKind::Page(Page::custom());
        let page = doc.add_block(layer, [0., 0., 300., 300.], page).unwrap();
        doc.insert_node(page, 0, NodeData::plain(Kind::Para, "text"));
        let flag = BlockKind::Flag {
            type_id: "todo".into(),
            label: "later".into(),
        };
        let flag = doc.add_block(layer, [20., 20., 1., 1.], flag).unwrap();
        let line = |y| stroke::pack_stroke(&[[20., y, 2.], [220., y, 2.]], 5);
        doc.add_stroke(layer, &line(30.));
        doc.add_stroke(layer, &line(500.));
        let ink = doc.stroke_id(layer, 0).unwrap();
        let free = doc.stroke_id(layer, 1).unwrap();
        let hang = ElementHandle::Stroke { layer, index: 0 };
        doc.anchor(&ElementHandle::Block(flag), page, 0, [0.; 2], false)
            .unwrap();
        doc.anchor(&hang, page, 0, [0.; 2], false).unwrap();
        doc.canvas_undo_boundary();
        let ids = [page, flag, ink, free].map(|id| id.to_string());
        (canvas, ids)
    }

    fn present(canvas: &Canvas, ids: &[String]) -> Vec<bool> {
        let there = |id: &String| element(&canvas.doc, id).is_some();
        ids.iter().map(there).collect()
    }

    #[test]
    fn deleting_a_page_takes_what_is_attached_in_one_undo_step() {
        let (mut canvas, ids) = canvas();
        assert_eq!(present(&canvas, &ids), [true; 4]);
        let picked = vec![ids[3].clone(), ids[0].clone()];
        assert!(canvas.remove(picked).is_empty());
        assert_eq!(present(&canvas, &ids), [false; 4]);
        assert!(matches!(canvas.undo(false), UndoResult::Applied));
        assert_eq!(present(&canvas, &ids), [true; 4]);
    }

    #[test]
    fn a_locked_attachment_keeps_the_page_and_everything_on_it() {
        for locked in [1, 2] {
            let (mut canvas, ids) = canvas();
            assert!(
                canvas
                    .set_locked(vec![ids[locked].clone()], true)
                    .is_empty()
            );
            let picked = vec![ids[0].clone(), ids[3].clone()];
            assert_eq!(canvas.remove(picked), [ids[0].clone()]);
            assert_eq!(present(&canvas, &ids), [true, true, true, false]);
        }
    }

    #[test]
    fn ink_moves_whether_or_not_it_hangs_on_a_page() {
        let (mut canvas, ids) = canvas();
        let bounds = |canvas: &Canvas, id: &String| {
            let e = element(&canvas.doc, id).unwrap();
            canvas.doc.bounds(&e).unwrap()
        };
        let before = [2, 3].map(|i| bounds(&canvas, &ids[i]));
        let refused = canvas.move_ink(ids.to_vec(), 10., 5.);
        assert_eq!(refused, ids[..2]);
        for (i, [x, y, w, h]) in [2, 3].into_iter().zip(before) {
            assert_eq!(bounds(&canvas, &ids[i]), [x + 10., y + 5., w, h]);
        }
    }

    #[test]
    fn ink_takes_the_pose_it_is_given() {
        let (mut canvas, ids) = canvas();
        // The free line runs from (20, 500) to (220, 500), 4 wide.
        let turned = [30., -20., 2., 2., std::f32::consts::FRAC_PI_2];
        let still = [0., 0., 1., 1., 0.];
        for (poses, expect) in [
            ([still, turned], [-974., 16., 8., 408.]),
            ([turned, still], [18., 498., 204., 4.]),
        ] {
            let refused = canvas.pose_ink(vec![ids[3].clone()], poses.as_flattened());
            assert!(refused.is_empty());
            let e = element(&canvas.doc, &ids[3]).unwrap();
            let bounds = canvas.doc.bounds(&e).unwrap();
            for (a, b) in bounds.iter().zip(expect) {
                assert!((a - b).abs() < 0.2, "{bounds:?} is not {expect:?}");
            }
        }
    }

    #[test]
    fn the_eraser_reaches_ink_on_a_page_and_free_ink_but_not_locked_ink() {
        let (mut canvas, ids) = canvas();
        canvas.set_locked(vec![ids[3].clone()], true);
        canvas.erase(&[120., 30., 5., 120., 500., 5.], false);
        assert_eq!(present(&canvas, &ids), [true, true, false, true]);
        canvas.set_locked(vec![ids[3].clone()], false);
        canvas.erase(&[120., 500., 5.], true);
        let layer = &canvas.doc.layers()[0];
        assert_eq!(layer.strokes(), 2, "cut in two");
    }
}
