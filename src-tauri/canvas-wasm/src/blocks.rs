use std::ops::Range;

use myelin_core::{
    block::{
        AudioSource, BlockKind, Id, ImageBlock, Layout, LineSpacing, OutputPlacement, OutputSource,
        Page, Preset, Segment, Sizing,
    },
    code::RunOutput,
    doc::{Document, ElementHandle, Import, ImportBlock, ImportBody, ImportPlace, TextFace},
    node::{MarkEdit, Marks, push_run},
    shape::Shape,
    stroke::HIGHLIGHT,
    transform::Transform,
};
use serde_json::{Map, Value, json};
use sha2::{Digest, Sha256};
use wasm_bindgen::prelude::*;

use crate::{Canvas, parse_id};

type Fields = Map<String, Value>;

/// Blocks go in and out as JSON; see `CanvasBlockPatch` in the editor package. An edit writes only the
/// fields it names, so edits of different fields on two devices both survive.
#[wasm_bindgen]
impl Canvas {
    /// The top layer that is shown and not locked, where new elements go.
    #[wasm_bindgen(js_name = drawingLayer)]
    pub fn drawing_layer(&self) -> Option<String> {
        let mut layers = self.doc.layers().iter().rev();
        layers
            .find(|l| l.visible && !self.doc.layer_locked(l.id))
            .map(|l| l.id.to_string())
    }

    /// Adds a block on top of `layer` under the id it already has. False when it cannot be stored.
    #[wasm_bindgen(js_name = addBlock)]
    pub fn add_block(&mut self, layer: &str, id: &str, block: &str) -> bool {
        self.try_add(layer, id, block).is_some()
    }

    /// False when the block is locked or gone, or a value is not valid; then nothing changed.
    #[wasm_bindgen(js_name = editBlock)]
    pub fn edit_block(&mut self, id: &str, patch: &str) -> bool {
        self.try_edit(id, patch).is_some()
    }

    /// The height layout gives a page or text box. Outside undo.
    #[wasm_bindgen(js_name = setLayoutHeight)]
    pub fn set_layout_height(&mut self, id: &str, height: f32) -> bool {
        parse_id(id).is_some_and(|id| self.doc.set_block_layout_height(id, height))
    }

    /// Saves what a running widget handed over. Works while it is locked, and is outside undo.
    #[wasm_bindgen(js_name = setWidgetState)]
    pub fn set_widget_state(&mut self, id: &str, state: Option<String>) -> bool {
        parse_id(id).is_some_and(|id| self.doc.set_widget_state(id, state.as_deref()))
    }

    /// Returns the new page's id.
    #[wasm_bindgen(js_name = insertPdfBlank)]
    pub fn insert_pdf_blank(&mut self, id: &str, at: usize, w: f32, h: f32) -> Option<String> {
        let page = self.doc.insert_pdf_blank(parse_id(id)?, at, [w, h])?;
        Some(page.to_string())
    }

    #[wasm_bindgen(js_name = movePdfPage)]
    pub fn move_pdf_page(&mut self, id: &str, page: &str, at: usize) -> bool {
        let ids = parse_id(id).zip(parse_id(page));
        ids.is_some_and(|(id, page)| self.doc.move_pdf_page(id, page, at))
    }

    /// Extracted text by page id; `texts` runs parallel to `pages`. Outside undo.
    #[wasm_bindgen(js_name = setPdfText)]
    pub fn set_pdf_text(&mut self, id: &str, pages: Vec<String>, texts: Vec<String>) -> bool {
        let pages: Option<Vec<_>> = pages.iter().map(|page| parse_id(page)).collect();
        let (Some(id), Some(pages)) = (parse_id(id), pages) else {
            return false;
        };
        let pages: Vec<_> = pages.into_iter().zip(texts).collect();
        self.doc.set_pdf_extracted_text(id, &pages)
    }

    #[wasm_bindgen(js_name = pdfText)]
    pub fn pdf_text(&self, id: &str, page: &str) -> Option<String> {
        self.doc.pdf_extracted_text(parse_id(id)?, parse_id(page)?)
    }

    /// False when another device made the block, or it is already being transcribed elsewhere.
    #[wasm_bindgen(js_name = claimTranscription)]
    pub fn claim_transcription(&mut self, id: &str) -> bool {
        parse_id(id).is_some_and(|id| self.doc.claim_audio_transcription(id))
    }

    #[wasm_bindgen(js_name = releaseTranscription)]
    pub fn release_transcription(&mut self, id: &str) -> bool {
        parse_id(id).is_some_and(|id| self.doc.release_audio_transcription(id))
    }

    /// `segments` is `[{ start, end, text }]` for the recording `blob`. Refused once there is a transcript.
    #[wasm_bindgen(js_name = publishTranscript)]
    pub fn publish_transcript(&mut self, id: &str, blob: &str, segments: &str) -> bool {
        let publish = || {
            let id = parse_id(id)?;
            let segments = serde_json::from_str::<Vec<Fields>>(segments).ok()?;
            let segments: Option<Vec<_>> = segments.iter().map(segment).collect();
            Some((id, segments?))
        };
        publish().is_some_and(|(id, s)| self.doc.publish_audio_transcript(id, blob, &s))
    }
}

impl Canvas {
    fn try_add(&mut self, layer: &str, id: &str, block: &str) -> Option<()> {
        let (layer, id) = (parse_id(layer)?, parse_id(id)?);
        let fields: Fields = serde_json::from_str(block).ok()?;
        let body = fields.get("body")?.as_object()?;
        if self.doc.layer_locked(layer) || self.doc.find_block(id).is_some() {
            return None;
        }
        let doc = &mut self.doc;
        let mut kind = blank(body)?;
        let saved = body.get("saved").and_then(Value::as_str);
        // A saved run this version cannot read is kept as it is.
        let unread = saved.filter(|saved| run_output(saved).is_none());
        if unread.is_some() {
            let mut rest = body.clone();
            rest.remove("saved");
            rest.remove("live");
            rest.insert("pinned".into(), true.into());
            change(doc, &mut kind, &rest)?;
        } else {
            change(doc, &mut kind, body)?;
        }
        let mut block = ImportBlock::new(floats(fields.get("rect")?)?, kind);
        block.saved = unread.map(Into::into);
        block.transform = pose(Transform::IDENTITY, &fields)?;
        if let BlockKind::Text { text, .. } = &mut block.kind {
            block.face = face(TextFace::default(), body)?;
            if let Some(runs) = body.get("runs").filter(|v| !v.is_null()) {
                text.clear();
                for (part, marks) in read_runs(doc, runs)? {
                    text.push_str(&part);
                    push_run(&mut block.runs, part.len(), marks);
                }
                if block.runs.iter().all(|r| r.1 == Marks::default()) {
                    block.runs.clear();
                }
            }
        }
        // Checked first: nothing may be left behind by a block that is refused halfway.
        let source = match body.get("source") {
            Some(source) if matches!(block.kind, BlockKind::Audio { .. }) => {
                Some(audio_source(body, source)?)
            }
            _ => None,
        };
        let item = Import {
            id,
            place: ImportPlace::Canvas,
            body: ImportBody::Block(Box::new(block)),
        };
        if !doc.import(layer, vec![item]).ok()?.is_empty() {
            return None;
        }
        if let Some(name) = body.get("fileName").and_then(Value::as_str)
            && matches!(doc.find_block(id)?.1.kind, BlockKind::Pdf { .. })
        {
            doc.set_pdf_file_name(id, name);
        }
        if body.get("horizontal") == Some(&json!(true)) {
            doc.set_pdf_horizontal(id, true);
        }
        source
            .is_none_or(|s| doc.set_audio_source(id, s))
            .then_some(())
    }

    fn try_edit(&mut self, id: &str, patch: &str) -> Option<()> {
        let id = parse_id(id)?;
        let patch: Fields = serde_json::from_str(patch).ok()?;
        let handle = ElementHandle::Block(id);
        if self.doc.is_locked(&handle) {
            // Of all edits, a locked block takes only the recording it is still waiting for.
            let body = patch.get("body")?.as_object()?;
            let source = audio_source(body, body.get("source")?)?;
            return self.doc.set_audio_source(id, source).then_some(());
        }
        let doc = &mut self.doc;
        let (_, block) = doc.find_block(id)?;
        let (before, mut kind) = (block.kind.clone(), block.kind.clone());
        let rect = match patch.get("rect") {
            Some(rect) => floats(rect)?,
            None => block.rect,
        };
        if rect[2] < 0. || rect[3] < 0. {
            return None;
        }
        let shown = block.transform;
        let transform = pose(shown, &patch)?;
        let empty = Fields::new();
        let body = match patch.get("body") {
            Some(body) => body.as_object()?,
            None => &empty,
        };

        if let BlockKind::Text { .. } = kind {
            edit_text(doc, id, body)?;
        } else if let (BlockKind::Audio { .. }, Some(source)) = (&kind, body.get("source")) {
            let source = audio_source(body, source)?;
            doc.set_audio_source(id, source).then_some(())?;
        } else {
            let live = matches!(
                &kind,
                BlockKind::CodeOutput {
                    source: OutputSource::Live { .. },
                    ..
                }
            );
            change(doc, &mut kind, body)?;
            match &kind {
                BlockKind::CodeOutput {
                    source: OutputSource::Snapshot(output),
                    ..
                } if live => {
                    doc.snapshot_output(id, rect, output.clone());
                }
                _ if kind != before => doc.set_kind(id, kind),
                _ => {}
            }
        }
        if let Some(name) = body.get("fileName").and_then(Value::as_str) {
            doc.set_pdf_file_name(id, name);
        }
        if let Some(horizontal) = body.get("horizontal").and_then(Value::as_bool) {
            doc.set_pdf_horizontal(id, horizontal);
        }
        if doc.find_block(id)?.1.rect != rect {
            doc.set_rect(&handle, rect)?;
        }
        if transform != shown {
            doc.edit_block_transform(
                id,
                Some(transform.translation()),
                Some(transform.scale()),
                Some(transform.radians()),
            );
        }
        Some(())
    }
}

/// A block of the kind `body` names, before its fields are filled in.
fn blank(body: &Fields) -> Option<BlockKind> {
    let blob = || Some(body.get("blob")?.as_str()?.into());
    Some(match body.get("kind")?.as_str()? {
        "page" => BlockKind::Page(Page::custom()),
        "image" => BlockKind::Image(ImageBlock {
            blob: blob()?,
            source_size: [0; 2],
            crop: [0.; 4],
            source_url: None,
        }),
        "flag" => BlockKind::Flag {
            type_id: String::new(),
            label: String::new(),
        },
        "text" => BlockKind::Text {
            text: String::new(),
            size: 24.,
            color: 0,
        },
        "latex" => BlockKind::Latex {
            src: String::new(),
            color: 0,
        },
        "pdf" => BlockKind::Pdf {
            blob: blob()?,
            pages: body
                .get("pageSizes")?
                .as_array()?
                .iter()
                .map(floats)
                .collect::<Option<_>>()?,
        },
        "shape" => BlockKind::Shape {
            shape: Shape::Rect,
            color: 0,
            size: 1.,
            dashed: false,
            filled: false,
        },
        "audio" => BlockKind::Audio {
            blob: None,
            transcript: Vec::new(),
        },
        "codeOutput" => BlockKind::CodeOutput {
            source: OutputSource::Empty {
                placement: OutputPlacement::Attached,
            },
            sizing: Sizing::Automatic,
        },
        "widget" => BlockKind::Widget {
            html: "".into(),
            state: None,
            sizing: Sizing::Automatic,
        },
        _ => return None,
    })
}

/// Applies the fields `body` names. `None` when one of them is not valid.
fn change(doc: &mut Document, kind: &mut BlockKind, body: &Fields) -> Option<()> {
    match kind {
        BlockKind::Page(page) => {
            text(body, "name", &mut page.name)?;
            number(body, "pageHeight", &mut page.page_h)?;
            number(body, "margin", &mut page.margin)?;
            flag(body, "pageNumbers", &mut page.page_numbers)?;
            if let Some(preset) = body.get("preset") {
                page.preset = match preset {
                    Value::Null => None,
                    value => Some(match value.as_str()? {
                        "letter" => Preset::Letter,
                        "a4" => Preset::A4,
                        _ => return None,
                    }),
                };
            }
            if let Some(layout) = body.get("layout") {
                page.layout = match layout.as_str()? {
                    "vertical" => Layout::Vertical,
                    "continuous" => Layout::Continuous,
                    _ => return None,
                };
            }
            if let Some(spacing) = body.get("lineSpacing") {
                page.line_spacing = LineSpacing::parse(spacing.as_str()?)?;
            }
        }
        BlockKind::Image(image) => {
            if let Some(blob) = body.get("blob") {
                image.blob = blob.as_str()?.into();
            }
            if let Some(size) = body.get("sourceSize") {
                let [w, h] = size.as_array()?.as_slice() else {
                    return None;
                };
                let side = |v: &Value| u32::try_from(v.as_u64()?).ok();
                image.source_size = [side(w)?, side(h)?];
            }
            if let Some(crop) = body.get("crop") {
                image.crop = floats(crop)?;
            }
            if let Some(url) = body.get("sourceUrl") {
                image.source_url = url.as_str().map(Into::into);
            }
        }
        BlockKind::Flag { type_id, label } => {
            text(body, "typeId", type_id)?;
            text(body, "label", label)?;
        }
        BlockKind::Text {
            text: value,
            size,
            color,
        } => {
            text(body, "text", value)?;
            number(body, "size", size)?;
            tint(doc, body, color)?;
        }
        BlockKind::Latex { src, color } => {
            text(body, "source", src)?;
            tint(doc, body, color)?;
        }
        BlockKind::Shape {
            shape,
            color,
            size,
            dashed,
            filled,
        } => {
            if let Some(name) = body.get("shape") {
                let points = body.get("points").and_then(Value::as_array);
                let points: Option<Vec<[f32; 2]>> =
                    points.into_iter().flatten().map(floats).collect();
                *shape = Shape::from_parts(name.as_str()?, points?.as_flattened())?;
            }
            number(body, "size", size)?;
            flag(body, "dashed", dashed)?;
            flag(body, "filled", filled)?;
            tint(doc, body, color)?;
        }
        BlockKind::CodeOutput { source, sizing } => {
            let placement = match body.get("pinned") {
                Some(pinned) if pinned.as_bool()? => OutputPlacement::Pinned,
                Some(_) => OutputPlacement::Attached,
                None => source.placement(),
            };
            if let Some(saved) = body.get("saved").filter(|v| !v.is_null()) {
                *source = OutputSource::Snapshot(run_output(saved.as_str()?)?);
            } else if let Some(live) = body.get("live").and_then(Value::as_object) {
                *source = OutputSource::Live {
                    frame: parse_id(live.get("frame")?.as_str()?)?,
                    node: parse_id(live.get("node")?.as_str()?)?,
                    placement,
                };
            } else if let OutputSource::Live { placement: at, .. }
            | OutputSource::Empty { placement: at } = source
            {
                *at = placement;
            }
            self::sizing(body, sizing)?;
        }
        BlockKind::Widget {
            html,
            state,
            sizing,
        } => {
            if let Some(value) = body.get("html") {
                *html = value.as_str()?.into();
            }
            if let Some(value) = body.get("state") {
                *state = value.as_str().map(Into::into);
            }
            self::sizing(body, sizing)?;
        }
        // Their sources have their own writers.
        BlockKind::Pdf { .. } | BlockKind::Audio { .. } => {}
    }
    Some(())
}

/// Turns the difference into single edits, so typing on another device in the same box survives.
fn edit_text(doc: &mut Document, id: Id, body: &Fields) -> Option<()> {
    let old = doc.text_face(id);
    let new = face(old.clone(), body)?;
    let runs = match body.get("runs").filter(|v| !v.is_null()) {
        Some(runs) => Some(read_runs(doc, runs)?),
        None => None,
    };
    let before = doc.find_block(id)?.1.kind.clone();
    let mut after = before.clone();
    change(doc, &mut after, body)?;
    let BlockKind::Text { text, size, color } = &mut after else {
        return None;
    };
    if let Some(runs) = &runs {
        *text = runs.iter().map(|r| r.0.as_str()).collect();
    }
    let (text, size, color) = (text.clone(), *size, *color);
    let BlockKind::Text {
        text: was,
        size: was_size,
        color: was_color,
    } = &before
    else {
        return None;
    };
    // Styling a whole box also clears what its runs override.
    let mut edits = Vec::new();
    if size != *was_size {
        edits.extend(whole(size).map(|s| MarkEdit::Size(Some(s))));
    }
    if color != *was_color {
        edits.push(MarkEdit::Color(Some(color as u8)));
    }
    if new.bold != old.bold {
        edits.push(MarkEdit::Bold(new.bold));
    }
    if new.italic != old.italic {
        edits.push(MarkEdit::Italic(new.italic));
    }
    if new.family != old.family {
        edits.push(MarkEdit::Family(new.family.clone()));
    }
    for edit in &edits {
        doc.style_text_block(id, edit);
    }
    if text != *was {
        let (range, added) = splice(was, &text);
        doc.edit_text_block(id, range, added).then_some(())?;
    }
    if size != *was_size && whole(size).is_none() {
        doc.set_kind(id, after);
    }
    if let Some(runs) = runs {
        let same = Look::of_box(&new, size, color);
        let mut now = looks(doc.text_block_runs(id)?, &same);
        now.reverse();
        let mut at = 0;
        for (length, look) in looks(runs, &same) {
            let end = at + length;
            while at < end {
                let (left, was) = now.last_mut()?;
                let step = (*left).min(end - at);
                for edit in look.edits_from(was) {
                    doc.format_text_block(id, at..at + step, &edit);
                }
                *left -= step;
                at += step;
                if *left == 0 {
                    now.pop();
                }
            }
        }
    }
    Some(())
}

/// How a run shows. What it only repeats from its box is left out, so it keeps following the box.
#[derive(Clone, PartialEq)]
struct Look {
    bold: bool,
    italic: bool,
    color: Option<u8>,
    size: Option<u16>,
    family: Option<std::sync::Arc<str>>,
}

impl Look {
    fn of_box(face: &TextFace, size: f32, color: u32) -> Self {
        Self {
            bold: face.bold,
            italic: face.italic,
            color: Some(color as u8),
            size: whole(size),
            family: face.family.clone(),
        }
    }

    fn edits_from(&self, was: &Self) -> Vec<MarkEdit> {
        let mut edits = Vec::new();
        if self.bold != was.bold {
            edits.push(MarkEdit::Bold(self.bold));
        }
        if self.italic != was.italic {
            edits.push(MarkEdit::Italic(self.italic));
        }
        if self.color != was.color {
            edits.push(MarkEdit::Color(self.color));
        }
        if self.size != was.size {
            edits.push(MarkEdit::Size(self.size));
        }
        if self.family != was.family {
            edits.push(MarkEdit::Family(self.family.clone()));
        }
        edits
    }
}

fn looks(runs: Vec<(String, Marks)>, around: &Look) -> Vec<(usize, Look)> {
    let look = |marks: &Marks| {
        let extra = marks.extra();
        Look {
            bold: marks.bold || (around.bold && !marks.unbold),
            italic: marks.italic || (around.italic && !marks.unitalic),
            color: extra.color.filter(|c| Some(*c) != around.color),
            size: extra.size.filter(|s| Some(*s) != around.size),
            family: extra
                .family
                .clone()
                .filter(|f| Some(f) != around.family.as_ref()),
        }
    };
    let mut out = Vec::new();
    for (text, marks) in &runs {
        push_run(&mut out, text.len(), look(marks));
    }
    out
}

/// The one range that differs, and what replaces it.
fn splice<'a>(old: &str, new: &'a str) -> (Range<usize>, &'a str) {
    let same = |(a, b): &(char, char)| a == b;
    let bytes = |(c, _): (char, char)| c.len_utf8();
    let head = old.chars().zip(new.chars());
    let head: usize = head.take_while(same).map(bytes).sum();
    let tail = old[head..].chars().rev().zip(new[head..].chars().rev());
    let tail: usize = tail.take_while(same).map(bytes).sum();
    (head..old.len() - tail, &new[head..new.len() - tail])
}

fn whole(size: f32) -> Option<u16> {
    (size.fract() == 0. && (1. ..=f32::from(u16::MAX)).contains(&size)).then_some(size as u16)
}

fn face(mut face: TextFace, body: &Fields) -> Option<TextFace> {
    flag(body, "bold", &mut face.bold)?;
    flag(body, "italic", &mut face.italic)?;
    if let Some(family) = body.get("family") {
        face.family = family.as_str().filter(|f| !f.is_empty()).map(Into::into);
    }
    Some(face)
}

fn read_runs(doc: &mut Document, runs: &Value) -> Option<Vec<(String, Marks)>> {
    let mut out = Vec::new();
    for run in runs.as_array()? {
        let [text, marks] = run.as_array()?.as_slice() else {
            return None;
        };
        let marks = marks.as_object()?;
        let on = |key, value| marks.get(key) == Some(&Value::Bool(value));
        let mut color = 0;
        tint(doc, marks, &mut color)?;
        let size = marks.get("size").and_then(Value::as_f64);
        let look = Marks {
            bold: on("bold", true),
            unbold: on("bold", false),
            italic: on("italic", true),
            unitalic: on("italic", false),
            ..Marks::default()
        }
        .with(|e| {
            e.color = marks.contains_key("rgba").then_some(color as u8);
            e.size = size.map(|s| s.round().clamp(1., f64::from(u16::MAX)) as u16);
            e.family = marks.get("family").and_then(Value::as_str).map(Into::into);
        });
        out.push((text.as_str()?.to_string(), look));
    }
    Some(out)
}

/// `rgba` is 0xRRGGBBAA, or null for the theme's ink.
fn tint(doc: &mut Document, body: &Fields, color: &mut u32) -> Option<()> {
    let mut highlight = *color as u8 & HIGHLIGHT != 0;
    flag(body, "highlight", &mut highlight)?;
    let index = match body.get("rgba") {
        None => *color as u8 & !HIGHLIGHT,
        Some(Value::Null) => 0,
        Some(rgba) => {
            let rgba = u32::try_from(rgba.as_u64()?).ok()?;
            doc.import_colors(&[rgba.to_be_bytes()])[0]
        }
    };
    *color = u32::from(index | if highlight { HIGHLIGHT } else { 0 });
    Some(())
}

fn pose(old: Transform, fields: &Fields) -> Option<Transform> {
    let pair = |key, old| fields.get(key).map_or(Some(old), floats);
    let mut radians = old.radians();
    number(fields, "radians", &mut radians)?;
    Transform::new(
        pair("translation", old.translation())?,
        pair("scale", old.scale())?,
        radians,
    )
}

fn sizing(body: &Fields, sizing: &mut Sizing) -> Option<()> {
    let mut manual = *sizing == Sizing::Manual;
    flag(body, "manualSize", &mut manual)?;
    *sizing = if manual {
        Sizing::Manual
    } else {
        Sizing::Automatic
    };
    Some(())
}

fn run_output(json: &str) -> Option<RunOutput> {
    let mut value: Value = serde_json::from_str(json).ok()?;
    value.as_object_mut()?.entry("dropped").or_insert(0.into());
    serde_json::from_value(value).ok()
}

fn audio_source(body: &Fields, source: &Value) -> Option<AudioSource> {
    let source = source.as_object()?;
    let string = |key| source.get(key).and_then(Value::as_str).unwrap_or_default();
    Some(AudioSource {
        blob: body.get("blob")?.as_str()?.into(),
        codec: "encoded".into(),
        mime_type: string("mimeType").into(),
        file_name: string("fileName").into(),
        duration: source.get("duration")?.as_f64()?,
    })
}

fn segment(fields: &Fields) -> Option<Segment> {
    let mut segment = Segment {
        start: 0.,
        end: 0.,
        text: String::new(),
    };
    number(fields, "start", &mut segment.start)?;
    number(fields, "end", &mut segment.end)?;
    text(fields, "text", &mut segment.text)?;
    Some(segment)
}

fn floats<const N: usize>(value: &Value) -> Option<[f32; N]> {
    let list: Option<Vec<f32>> = (value.as_array()?.iter())
        .map(|v| Some(v.as_f64()? as f32).filter(|v| v.is_finite()))
        .collect();
    list?.try_into().ok()
}

fn number(fields: &Fields, key: &str, to: &mut f32) -> Option<()> {
    if let Some(value) = fields.get(key) {
        *to = Some(value.as_f64()? as f32).filter(|v| v.is_finite())?;
    }
    Some(())
}

fn flag(fields: &Fields, key: &str, to: &mut bool) -> Option<()> {
    if let Some(value) = fields.get(key) {
        *to = value.as_bool()?;
    }
    Some(())
}

fn text(fields: &Fields, key: &str, to: &mut String) -> Option<()> {
    if let Some(value) = fields.get(key) {
        *to = value.as_str()?.to_string();
    }
    Some(())
}

/// The name media is stored under. Takes the bytes in parts, because this module's memory never
/// shrinks again.
#[wasm_bindgen]
#[derive(Default)]
pub struct MediaHash(Sha256);

#[wasm_bindgen]
impl MediaHash {
    #[wasm_bindgen(constructor)]
    pub fn new() -> Self {
        Self::default()
    }

    pub fn add(&mut self, part: &[u8]) {
        self.0.update(part);
    }

    pub fn finish(self) -> String {
        let digest = self.0.finalize();
        digest.iter().map(|byte| format!("{byte:02x}")).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn canvas() -> (Canvas, String) {
        let mut canvas = Canvas::new(None, "a").ok().unwrap();
        let layer = canvas.add_layer();
        (canvas, layer)
    }

    fn added(body: Value) -> (Canvas, String) {
        let (mut canvas, layer) = canvas();
        let id = Id::new().to_string();
        let block = json!({ "rect": [1., 2., 30., 40.], "body": body });
        assert!(canvas.add_block(&layer, &id, &block.to_string()));
        canvas.undo_boundary();
        (canvas, id)
    }

    fn runs(canvas: &Canvas, id: &str) -> Vec<(String, bool, Option<u8>)> {
        let runs = canvas.doc.text_block_runs(parse_id(id).unwrap()).unwrap();
        let run = |(text, m): (String, Marks)| (text, m.bold, m.extra().color);
        runs.into_iter().map(run).collect()
    }

    #[test]
    fn typing_on_two_devices_in_one_text_box_keeps_both() {
        let (mut a, id) = added(json!({ "kind": "text", "text": "mid 😀" }));
        let mut b = Canvas::new(Some(a.encode()), "b").ok().unwrap();
        let edit = |canvas: &mut Canvas, runs: Value| {
            let patch = json!({ "body": { "runs": runs } }).to_string();
            assert!(canvas.edit_block(&id, &patch));
        };
        edit(&mut a, json!([["start mid 😀", {}]]));
        edit(&mut b, json!([["mid ", {}], ["😀 end", { "bold": true }]]));
        a.apply_remote(&b.encode()).ok();
        let expect = [
            ("start mid ".into(), false, None),
            ("😀 end".into(), true, None),
        ];
        assert_eq!(runs(&a, &id), expect);
    }

    #[test]
    fn a_run_that_repeats_its_box_follows_it_later() {
        let (mut canvas, id) =
            added(json!({ "kind": "text", "text": "ab", "rgba": 0x0000ffffu32 }));
        let blue = json!({ "rgba": 0x0000ffffu32 });
        let red = json!({ "rgba": 0xff0000ffu32 });
        let patch = json!({ "body": { "runs": [["a", blue], ["b", red]] } });
        assert!(canvas.edit_block(&id, &patch.to_string()));
        let found = runs(&canvas, &id);
        assert_eq!((found[0].2, found[1].2.is_some()), (None, true));
        canvas.undo_boundary();
        assert!(canvas.edit_block(&id, &json!({ "body": { "rgba": null } }).to_string()));
        assert_eq!(runs(&canvas, &id), [("ab".into(), false, None)]);
        canvas.undo(false);
        assert_eq!(runs(&canvas, &id), found);
    }

    #[test]
    fn a_refused_edit_changes_nothing() {
        let body = json!({ "kind": "shape", "shape": "rect", "size": 4 });
        let (mut canvas, id) = added(body);
        let before = canvas.encode();
        for patch in [
            json!({ "rect": [0., 0., -1., 5.], "body": { "dashed": true } }),
            json!({ "rect": [0., 0., 9., 5.], "body": { "shape": "line", "points": [[0, 0]] } }),
            json!({ "scale": [0., 1.], "body": { "size": "big" } }),
        ] {
            assert!(!canvas.edit_block(&id, &patch.to_string()));
        }
        assert_eq!(canvas.encode(), before);
        canvas.set_locked(vec![id.clone()], true);
        assert!(!canvas.edit_block(&id, r#"{"rect":[0,0,9,9]}"#));
    }
}
