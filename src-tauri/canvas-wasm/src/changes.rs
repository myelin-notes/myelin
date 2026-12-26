use std::{
    collections::{HashMap, HashSet},
    hash::{DefaultHasher, Hash, Hasher},
};

use myelin_core::{
    block::{Block, BlockKind, Id, Layout, OutputPlacement, OutputSource, Preset, Sizing},
    doc::{
        CanvasStyle, Document, ElementHandle, FallbackInk, Layer, LayerId, PaintRun, PdfPageSource,
    },
    shape::Shape,
    stroke::Geometry,
    transform::Affine,
};
use serde_json::{Map, Value, json};

use crate::edits::pdf_page_of;

/// What the editor has been told so far. A default one makes the next `diff` describe everything.
#[derive(Default)]
pub struct Seen {
    layers: Vec<SeenLayer>,
    blocks: HashMap<Id, Value>,
    /// Attached ink, with a mark that changes with its look, and where it is.
    ink: HashMap<Id, (u64, [f32; 6], bool)>,
    /// Core's revision does not cover where layout put attached elements.
    origins: HashMap<Id, [f32; 2]>,
    blocks_rev: Option<u64>,
    colors: Vec<(u8, [u8; 4])>,
    style: Option<CanvasStyle>,
    locked: Vec<Id>,
}

struct SeenLayer {
    id: LayerId,
    visible: bool,
    locked: bool,
    order: Vec<Id>,
    epoch: u64,
    splice_revision: u64,
    removed: usize,
    edited: u64,
}

struct AttachedInk {
    frame: Id,
    /// Relative to its anchor point on a page, in world units otherwise.
    line: Geometry,
    /// From there to where it shows, column-major.
    matrix: [f32; 6],
    makes_space: bool,
    pdf_page: Option<Id>,
}

impl Seen {
    /// Everything that changed since the last call. `None` when nothing did.
    pub fn diff(&mut self, doc: &Document) -> Option<Value> {
        let mut out = Map::new();
        let revised = self.blocks_rev != Some(doc.blocks_rev());
        self.blocks_rev = Some(doc.blocks_rev());

        let fallback = doc.fallback_ink();
        let mut old: HashMap<LayerId, SeenLayer> =
            self.layers.drain(..).map(|l| (l.id, l)).collect();
        let had: Vec<(LayerId, bool, bool)> = doc
            .layers()
            .iter()
            .filter_map(|l| old.get(&l.id).map(|o| (o.id, o.visible, o.locked)))
            .collect();
        let removed_layer = old.len() != had.len();

        let mut orders = Vec::new();
        let mut strokes = Vec::new();
        let mut gone: HashSet<Id> = HashSet::new();
        let mut kept: HashSet<Id> = HashSet::new();
        for layer in doc.layers() {
            let before = old.remove(&layer.id);
            let order = order(doc, layer, &fallback);
            let splice = splice(before.as_ref().map_or(&[], |b| &b.order), &order);
            let mut fresh = HashSet::new();
            if let Some((at, dropped, added)) = splice {
                let before = before.as_ref().map_or(&[][..], |b| &b.order);
                gone.extend(&before[at..at + dropped]);
                fresh.extend(&order[at..at + added]);
                kept.extend(&fresh);
                for id in &before[at..at + dropped] {
                    fresh.remove(id);
                }
                orders.push(json!({
                    "layer": layer.id.to_string(),
                    "at": at,
                    "remove": dropped,
                    "insert": strings(&order[at..at + added]),
                }));
            }
            let mut indices: Vec<u32> = match before.as_ref().and_then(|b| restyled(layer, b)) {
                Some(mut indices) => {
                    indices.extend(fresh.iter().filter_map(|&id| layer.stroke_index(id)));
                    indices
                }
                None => (0..layer.strokes()).collect(),
            };
            indices.sort_unstable();
            indices.dedup();
            for index in indices {
                let bounds = layer.stroke_bounds()[index as usize];
                if let Some(id) = doc.stroke_id(layer.id, index)
                    && bounds[0].is_finite()
                {
                    strokes.push(json!({ "id": id.to_string(), "bounds": bounds }));
                }
            }
            self.layers.push(SeenLayer {
                id: layer.id,
                visible: layer.visible,
                locked: doc.layer_locked(layer.id),
                order,
                epoch: layer.epoch(),
                splice_revision: layer.splice_revision(),
                removed: layer.removed().len(),
                edited: layer.edit_cursor(),
            });
        }
        gone.extend(old.values().flat_map(|l| &l.order));
        gone.retain(|id| !kept.contains(id));

        let now: Vec<_> = self
            .layers
            .iter()
            .map(|l| (l.id, l.visible, l.locked))
            .collect();
        if removed_layer || had != now {
            let layers = now.iter().map(|(id, visible, locked)| {
                json!({ "id": id.to_string(), "visible": visible, "locked": locked })
            });
            out.insert("layers".into(), layers.collect());
        }

        let settled = &self.origins == doc.origins();
        if !settled {
            self.origins.clone_from(doc.origins());
        }
        if revised || !settled || !orders.is_empty() {
            strokes.extend(self.diff_ink(doc, &fallback));
        }
        if revised {
            out.insert("blocksRevision".into(), json!(doc.blocks_rev()));
        }
        let blocks = self.diff_blocks(doc);
        let colors = doc.colors();
        if colors != self.colors {
            let list = colors
                .iter()
                .map(|(index, rgba)| json!([index, u32::from_be_bytes(*rgba)]));
            out.insert("colors".into(), list.collect());
            self.colors = colors;
        }
        let locked = doc.locked_elements();
        if locked != self.locked {
            out.insert("locked".into(), strings(&locked));
            self.locked = locked;
        }
        let style = doc.canvas_style();
        if self.style.as_ref() != Some(&style) {
            out.insert("style".into(), describe_style(&style));
            self.style = Some(style);
        }
        for (key, list) in [("orders", orders), ("strokes", strokes), ("blocks", blocks)] {
            if !list.is_empty() {
                out.insert(key.into(), list.into());
            }
        }
        if !gone.is_empty() {
            let mut gone: Vec<_> = gone.into_iter().collect();
            gone.sort_unstable();
            out.insert("removed".into(), strings(&gone));
        }
        (!out.is_empty()).then(|| out.into())
    }

    fn diff_ink(&mut self, doc: &Document, fallback: &[std::sync::Arc<FallbackInk>]) -> Vec<Value> {
        let mut changed = Vec::new();
        let ink: HashMap<Id, (u64, [f32; 6], bool)> = attached_ink(doc, fallback)
            .map(|(id, ink)| {
                let state = (ink.mark(), ink.matrix, ink.makes_space);
                let before = self.ink.get(&id);
                if before != Some(&state) {
                    changed.push(json!({
                        "id": id.to_string(),
                        "bounds": ink.line.bounds(),
                        "frame": ink.frame.to_string(),
                        "matrix": ink.matrix,
                        "makesSpace": ink.makes_space,
                        "pdfPage": ink.pdf_page.map(|id| id.to_string()),
                        "moved": before.is_some_and(|b| b.0 == state.0),
                    }));
                }
                (id, state)
            })
            .collect();
        // Ink let go by its page can keep its place in the order, so the orders alone don't show it.
        for id in self.ink.keys().filter(|id| !ink.contains_key(id)) {
            let free = doc
                .layers()
                .iter()
                .find_map(|l| Some(l.stroke_bounds()[l.stroke_index(*id)? as usize]));
            changed.extend(free.map(|b| json!({ "id": id.to_string(), "bounds": b })));
        }
        self.ink = ink;
        changed
    }

    // ponytail: describes every block on every call; core's revision misses some fields. Track dirty ids in core
    // if a note with many widgets or long transcripts lags.
    fn diff_blocks(&mut self, doc: &Document) -> Vec<Value> {
        let blocks = doc.layers().iter().flat_map(|l| doc.blocks(l.id));
        let now: HashMap<Id, Value> = blocks.map(|b| (b.id, describe(doc, b))).collect();
        let changed = now
            .iter()
            .filter(|(id, block)| self.blocks.get(id) != Some(block))
            .map(|(_, block)| block.clone())
            .collect();
        self.blocks = now;
        changed
    }
}

/// The shape of a stroke, wherever it lives. Ink on a page is relative to its anchor point.
pub fn stroke(doc: &Document, id: Id) -> Option<Geometry> {
    let free = doc
        .layers()
        .iter()
        .find_map(|l| doc.display_stroke(l.id, l.stroke_index(id)?));
    free.or_else(|| {
        attached_ink(doc, &doc.fallback_ink()).find_map(|(at, ink)| (at == id).then_some(ink.line))
    })
}

/// Bottom to top.
fn order(doc: &Document, layer: &Layer, fallback: &[std::sync::Arc<FallbackInk>]) -> Vec<Id> {
    let mut order = Vec::with_capacity(layer.strokes() as usize);
    for run in layer.paint_order() {
        match run {
            PaintRun::Strokes(range) => {
                order.extend(range.filter_map(|i| doc.stroke_id(layer.id, i)))
            }
            PaintRun::Block(id) => order.push(id),
            PaintRun::Ink(_, ids) => order.extend(ids.iter()),
        }
    }
    // Ink whose page is gone paints above its layer, as in the native app.
    order.extend(
        fallback
            .iter()
            .filter(|i| i.layer == layer.id)
            .map(|i| i.id),
    );
    order
}

/// The one range that differs: where it starts, how many go and how many come.
fn splice(old: &[Id], new: &[Id]) -> Option<(usize, usize, usize)> {
    let at = old.iter().zip(new).take_while(|(a, b)| a == b).count();
    let (old, new) = (&old[at..], &new[at..]);
    let tail = old
        .iter()
        .rev()
        .zip(new.iter().rev())
        .take_while(|(a, b)| a == b)
        .count();
    let (gone, come) = (old.len() - tail, new.len() - tail);
    (gone + come > 0).then_some((at, gone, come))
}

/// The strokes whose look changed, besides added ones. `None` means any of them may have.
fn restyled(layer: &Layer, before: &SeenLayer) -> Option<Vec<u32>> {
    if layer.epoch() != before.epoch {
        return None;
    }
    let mut changed: Vec<u32> = layer
        .edits_since(before.edited)?
        .iter()
        .filter_map(|&id| layer.stroke_index(id))
        .collect();
    if layer.splice_revision() != before.splice_revision {
        // The ranges only describe the last batch, and only while nothing was removed around it.
        if layer.splice_revision() != before.splice_revision + 1
            || layer.removed().len() != before.removed
        {
            return None;
        }
        let mut shift = 0;
        for splice in layer.splices() {
            let start = splice.old.start as isize + shift;
            changed.extend(start as u32..start as u32 + splice.count as u32);
            shift += splice.count as isize - splice.old.len() as isize;
        }
        changed.retain(|&i| i < layer.strokes());
    }
    Some(changed)
}

fn attached_ink<'a>(
    doc: &'a Document,
    fallback: &'a [std::sync::Arc<FallbackInk>],
) -> impl Iterator<Item = (Id, AttachedInk)> + 'a {
    let on_pages = doc
        .layers()
        .iter()
        .flat_map(|l| doc.blocks(l.id))
        .filter_map(|b| match &b.kind {
            BlockKind::Page(page) => Some((b, page)),
            _ => None,
        })
        .flat_map(move |(b, page)| {
            page.ink.iter().map(move |ink| {
                let origin = doc.origin(ink.id);
                let shift = [b.rect[0] + origin[0], b.rect[1] + origin[1]];
                let at = AttachedInk {
                    frame: b.id,
                    line: ink.geometry(),
                    matrix: matrix(shift, b.affine()),
                    makes_space: ink.place.makes_space,
                    pdf_page: None,
                };
                (ink.id, at)
            })
        });
    let world = move |ink: &FallbackInk| {
        let line = if ink.wide.is_empty() {
            Geometry::Packed(ink.points.clone())
        } else {
            Geometry::Wide(ink.wide.clone())
        };
        let at = AttachedInk {
            frame: ink.page,
            line,
            matrix: matrix([0.; 2], doc.ink_affine(ink.page, ink.id)),
            makes_space: false,
            pdf_page: doc.pdf_ink_target(ink.page, ink.id),
        };
        (ink.id, at)
    };
    on_pages
        .chain(doc.pdf_ink().into_iter().map(move |ink| world(&ink)))
        .chain(fallback.iter().map(move |ink| world(ink)))
}

/// `shift`, then `map`.
fn matrix(shift: [f32; 2], map: Option<Affine>) -> [f32; 6] {
    let ([a, b, c, d], [x, y]) = match map {
        Some(map) => (map.linear(), map.apply(shift)),
        None => ([1., 0., 0., 1.], shift),
    };
    [a, b, c, d, x, y]
}

impl AttachedInk {
    fn mark(&self) -> u64 {
        let mut hasher = DefaultHasher::new();
        (self.frame, self.pdf_page).hash(&mut hasher);
        for sample in self.line.samples() {
            sample.gpu_words().hash(&mut hasher);
        }
        hasher.finish()
    }
}

fn describe(doc: &Document, block: &Block) -> Value {
    let anchor = doc
        .anchored(&ElementHandle::Block(block.id))
        .map(|(frame, makes_space)| {
            json!({
                "frame": frame.to_string(),
                "makesSpace": makes_space,
                "pdfPage": block.anchor.as_ref().and_then(pdf_page_of).map(|id| id.to_string()),
            })
        });
    json!({
        "id": block.id.to_string(),
        "rect": block.rect,
        "translation": block.transform.translation(),
        "scale": block.transform.scale(),
        "radians": block.transform.radians(),
        "anchor": anchor,
        "body": body(doc, block),
    })
}

fn describe_style(style: &CanvasStyle) -> Value {
    json!({
        "pattern": style.pattern.map(|p| p.name()),
        "backgroundMode": style.background_mode.map(|m| m.name()),
        "background": style.background,
        "patternMode": style.pattern_mode.map(|m| m.name()),
        "patternColor": style.pattern_color,
        "tile": style.tile.as_ref().map(|tile| match tile {
            Some(tile) => json!({ "blob": &*tile.blob, "size": tile.world_size }),
            None => json!("none"),
        }),
    })
}

fn body(doc: &Document, block: &Block) -> Value {
    match &block.kind {
        BlockKind::Page(page) => json!({
            "kind": "page",
            "name": page.name,
            "preset": page.preset.map(|p| match p {
                Preset::Letter => "letter",
                Preset::A4 => "a4",
            }),
            "pageHeight": page.page_h,
            "margin": page.margin,
            "layout": match page.layout {
                Layout::Vertical => "vertical",
                Layout::Continuous => "continuous",
            },
            "pageNumbers": page.page_numbers,
            "lineSpacing": page.line_spacing.as_str(),
        }),
        BlockKind::Image(image) => json!({
            "kind": "image",
            "blob": &*image.blob,
            "sourceSize": image.source_size,
            "crop": image.crop,
            "sourceUrl": image.source_url,
        }),
        BlockKind::Flag { type_id, label } => {
            json!({ "kind": "flag", "typeId": type_id, "label": label })
        }
        BlockKind::Text { text, size, color } => {
            let face = doc.text_face(block.id);
            json!({
                "kind": "text",
                "text": text,
                "runs": doc.text_block_runs(block.id),
                "size": size,
                "color": color,
                "family": face.family.as_deref(),
                "bold": face.bold,
                "italic": face.italic,
            })
        }
        BlockKind::Latex { src, color } => {
            json!({ "kind": "latex", "source": src, "color": color })
        }
        BlockKind::Pdf { blob, pages } => json!({
            "kind": "pdf",
            "blob": &**blob,
            "sourceSizes": pages,
            "fileName": doc.pdf_file_name(block.id),
            "horizontal": doc.pdf_horizontal(block.id),
            "pages": doc.pdf_pages(block.id).map(|pages| {
                pages
                    .iter()
                    .map(|p| json!({
                        "id": p.id.to_string(),
                        "sourceIndex": match p.source {
                            PdfPageSource::Original(index) => Some(index),
                            PdfPageSource::Blank => None,
                        },
                        "size": p.size,
                    }))
                    .collect::<Value>()
            }),
        }),
        BlockKind::Shape {
            shape,
            color,
            size,
            dashed,
            filled,
        } => json!({
            "kind": "shape",
            "shape": shape.name(),
            "points": corners(shape),
            "color": color,
            "size": size,
            "dashed": dashed,
            "filled": filled,
        }),
        BlockKind::Audio { blob, transcript } => json!({
            "kind": "audio",
            "blob": blob.as_deref(),
            "source": doc.audio_source(block.id).map(|s| json!({
                "codec": s.codec,
                "mimeType": s.mime_type,
                "fileName": s.file_name,
                "duration": s.duration,
            })),
            "creator": doc.audio_creator(block.id),
            "transcriber": doc.audio_claim(block.id).as_deref(),
            "transcript": transcript
                .iter()
                .map(|s| json!({ "start": s.start, "end": s.end, "text": s.text }))
                .collect::<Value>(),
        }),
        BlockKind::CodeOutput { source, sizing } => json!({
            "kind": "codeOutput",
            "live": match source {
                OutputSource::Live { frame, node, .. } => {
                    json!({ "frame": frame.to_string(), "node": node.to_string() })
                }
                _ => Value::Null,
            },
            "saved": doc.saved_output_payload(block.id),
            "pinned": source.placement() == OutputPlacement::Pinned,
            "manualSize": *sizing == Sizing::Manual,
        }),
        BlockKind::Widget {
            html,
            state,
            sizing,
        } => json!({
            "kind": "widget",
            "html": &**html,
            "state": state.as_deref(),
            "manualSize": *sizing == Sizing::Manual,
        }),
    }
}

/// In the unit square of the block's rect.
fn corners(shape: &Shape) -> Vec<[f32; 2]> {
    match shape {
        Shape::Line(points) => points.to_vec(),
        Shape::Triangle(points) => points.to_vec(),
        Shape::Quad(points) => points.to_vec(),
        Shape::Rect | Shape::Ellipse => Vec::new(),
    }
}

fn strings(ids: &[Id]) -> Value {
    ids.iter().map(|id| Value::from(id.to_string())).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use myelin_core::{
        block::Page,
        node::{Kind, NodeData},
        stroke::pack,
        transform::Affine,
    };

    /// What the editor would hold after applying every change it was sent.
    #[derive(Default, PartialEq, Debug)]
    struct Mirror {
        layers: Value,
        colors: Value,
        locked: Value,
        orders: HashMap<String, Vec<Value>>,
        strokes: HashMap<String, (Value, Option<Geometry>)>,
        blocks: HashMap<String, Value>,
    }

    impl Mirror {
        fn apply(&mut self, doc: &Document, change: Value) {
            let list = |key: &str| change[key].as_array().cloned().unwrap_or_default();
            let text = |v: &Value| v.as_str().unwrap().to_string();
            for id in list("removed") {
                self.strokes.remove(id.as_str().unwrap());
                self.blocks.remove(id.as_str().unwrap());
            }
            if let Some(layers) = change.get("layers") {
                self.layers = layers.clone();
                let ids: Vec<_> = list("layers").iter().map(|l| text(&l["id"])).collect();
                self.orders.retain(|id, _| ids.contains(id));
                for id in ids {
                    self.orders.entry(id).or_default();
                }
            }
            if let Some(colors) = change.get("colors") {
                self.colors = colors.clone();
            }
            if let Some(locked) = change.get("locked") {
                self.locked = match list("locked").is_empty() {
                    true => Value::Null,
                    false => locked.clone(),
                };
            }
            for o in list("orders") {
                let at = o["at"].as_u64().unwrap() as usize;
                let end = at + o["remove"].as_u64().unwrap() as usize;
                let insert = o["insert"].as_array().unwrap().clone();
                let order = self.orders.get_mut(o["layer"].as_str().unwrap()).unwrap();
                order.splice(at..end, insert);
            }
            for mut s in list("strokes") {
                let id = text(&s["id"]);
                let line = match s.as_object_mut().unwrap().remove("moved") {
                    Some(Value::Bool(true)) => self.strokes.remove(&id).unwrap().1,
                    _ => stroke(doc, id.parse().unwrap()),
                };
                self.strokes.insert(id, (s, line));
            }
            for b in list("blocks") {
                self.blocks.insert(text(&b["id"]), b);
            }
        }
    }

    struct Random(u64);

    impl Random {
        fn below(&mut self, n: usize) -> usize {
            self.0 = self
                .0
                .wrapping_mul(6364136223846793005)
                .wrapping_add(1442695040888963407);
            (self.0 >> 33) as usize % n.max(1)
        }

        fn at(&mut self) -> [f32; 2] {
            [self.below(400) as f32, self.below(400) as f32]
        }
    }

    fn edit(doc: &mut Document, rng: &mut Random) -> &'static str {
        let layers: Vec<_> = doc.layers().iter().map(|l| (l.id, l.strokes())).collect();
        let Some(&(layer, strokes)) = layers.get(rng.below(layers.len())) else {
            doc.add_layer();
            return "layer";
        };
        let index = rng.below(strokes as usize) as u32;
        let [x, y] = rng.at();
        let line = |color| {
            let point = |i: u32| {
                pack(
                    [x + i as f32 * 12., y + (i % 3) as f32 * 9., 2.],
                    color,
                    i > 0,
                )
            };
            Geometry::Packed((0..8).map(point).collect())
        };
        let blocks: Vec<_> = doc.blocks(layer).iter().map(|b| b.id).collect();
        let block = blocks.get(rng.below(blocks.len())).copied();
        let stroke = ElementHandle::Stroke { layer, index };
        let any = match block {
            Some(id) if rng.below(2) == 0 => ElementHandle::Block(id),
            _ => stroke.clone(),
        };
        match rng.below(26) {
            25 => {
                let ids: Vec<_> = attached_ink(doc, &[]).map(|(id, _)| id).collect();
                let id = ids.get(rng.below(ids.len())).copied();
                doc.set_origins(&id.map(|id| (id, [x, y])).into_iter().collect::<Vec<_>>());
                "origin"
            }
            24 => {
                doc.set_locked(&any, rng.below(3) == 0);
                "lock"
            }
            0..=4 => {
                let color = doc.declare_color([rng.below(3) as u8, 9, 9, 255]);
                doc.add_stroke_geometry(layer, &line(color));
                "stroke"
            }
            5 | 6 => {
                doc.cut_strokes(layer, &[([x, y], 25.)]);
                "cut"
            }
            7 => {
                doc.remove(&any);
                "remove"
            }
            8 => {
                doc.translate_strokes(layer, &[index], [8., 0.]);
                "translate"
            }
            9 => {
                doc.recolor_strokes(layer, &[index], 3);
                "recolor"
            }
            10 => {
                doc.transform_strokes(
                    layer,
                    &[index],
                    Affine::between([0., 0., 10., 10.], [0., 0., 15., 15.]),
                );
                "transform"
            }
            11 => {
                doc.reorder(layer, &[any], rng.below(2) == 0);
                "reorder"
            }
            12 => {
                let to = layers[rng.below(layers.len())].0;
                doc.move_to_layer(&any, to);
                "move to layer"
            }
            13 => {
                doc.add_layer();
                "layer"
            }
            14 if layers.len() > 2 => {
                doc.remove_layer(layer);
                "remove layer"
            }
            15 => {
                doc.set_visible(layer, rng.below(2) == 0);
                "visible"
            }
            16 => {
                let id = doc.add_block(
                    layer,
                    [x, y, 300., 400.],
                    BlockKind::Page(Page::preset(Preset::A4)),
                );
                doc.insert_node(id.unwrap(), 0, NodeData::plain(Kind::Para, "text"));
                "page"
            }
            17 => {
                let text = BlockKind::Text {
                    text: "hello".into(),
                    size: 16.,
                    color: 0,
                };
                doc.add_block(layer, [x, y, 90., 20.], text);
                "text box"
            }
            18 => {
                if let Some(id) = block {
                    doc.edit_block_transform(id, Some([x, y]), None, Some(0.5));
                    doc.edit_text_block(id, 0..1, "J");
                }
                "edit block"
            }
            19 | 20 => {
                let page = doc
                    .layers()
                    .iter()
                    .flat_map(|l| doc.blocks(l.id))
                    .find(|b| matches!(&b.kind, BlockKind::Page(p) if !p.nodes.is_empty()));
                if let Some(page) = page.map(|b| b.id) {
                    doc.anchor(&any, page, 0, [0.; 2], false);
                }
                "anchor"
            }
            21 => {
                let ink =
                    doc.layers()
                        .iter()
                        .flat_map(|l| l.paint_order())
                        .find_map(|run| match run {
                            PaintRun::Ink(page, ids) => {
                                Some(ElementHandle::Ink { page, id: ids[0] })
                            }
                            _ => None,
                        });
                doc.unanchor(&ink.unwrap_or(any));
                "unanchor"
            }
            _ => {
                doc.canvas_undo(rng.below(3) == 0);
                "undo"
            }
        }
    }

    #[test]
    fn changes_add_up_to_the_whole_canvas() {
        let mut attached = 0;
        // 19 and 115 reach a cut beside a removal, and ink let go without moving in the order.
        for seed in [1, 2, 3, 4, 19, 115] {
            let mut rng = Random(seed);
            let mut a = Document::new();
            a.add_layer();
            let mut b = Document::load(&a.encode()).unwrap();
            a.enable_canvas_history();
            b.enable_canvas_history();
            let (mut seen, mut mirror) = (Seen::default(), Mirror::default());
            for step in 0..150 {
                let mut names = Vec::new();
                for _ in 0..=rng.below(3) {
                    a.canvas_undo_boundary();
                    names.push(edit(&mut a, &mut rng));
                }
                if rng.below(4) == 0 {
                    edit(&mut b, &mut rng);
                    a.apply_remote(&b.update_since(&a.state_vector())).unwrap();
                    b.apply_remote(&a.update_since(&b.state_vector())).unwrap();
                    names.push("remote");
                }
                if let Some(change) = seen.diff(&a) {
                    mirror.apply(&a, change);
                }
                assert!(seen.diff(&a).is_none(), "repeated a change");
                let mut whole = Mirror::default();
                whole.apply(&a, Seen::default().diff(&a).unwrap());
                attached += whole
                    .strokes
                    .values()
                    .filter(|s| !s.0["frame"].is_null())
                    .count();
                assert_eq!(mirror, whole, "seed {seed}, step {step}, after {names:?}");
            }
        }
        assert!(attached > 20, "{attached}");
    }
}
