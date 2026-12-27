use std::collections::HashMap;

use myelin_core::{
    block::{BlockKind, Id, LineSpacing, OutputSource},
    code,
    doc::{Document, ElementHandle},
    node::{InlineObject, Kind, MarkEdit, Marks, Node, NodeData, OBJECT, Pos, Prop},
    table::{CellData, Table},
};
use serde::{Deserialize, Serialize};
use wasm_bindgen::prelude::*;

use crate::{Canvas, parse_id};

/// Per page being shown, its nodes and their revisions as last reported.
pub type SeenPages = HashMap<Id, Vec<(Id, u64)>>;

#[derive(Serialize, Deserialize)]
struct PageNode {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    id: Option<Id>,
    #[serde(flatten)]
    block: TextBlock,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    spacing: Option<String>,
}

#[derive(Serialize, Deserialize)]
struct TextBlock {
    kind: NodeKind,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    runs: Vec<Run>,
}

#[derive(Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
enum NodeKind {
    Paragraph,
    Heading {
        level: u8,
    },
    Quote {
        callout: Option<String>,
    },
    Bullet {
        level: u8,
    },
    Ordered {
        level: u8,
        start: u32,
    },
    Task {
        level: u8,
        checked: bool,
    },
    Code {
        lang: String,
        /// Only code in a table cell has one.
        #[serde(default)]
        id: Option<Id>,
    },
    Math,
    Mermaid,
    Figure {
        src: String,
        alt: String,
        width: Option<f32>,
        aspect: Option<f32>,
        caption: Vec<Run>,
    },
    Rule,
    Break,
    Table {
        ratios: Option<Vec<f64>>,
        /// Null where a merged cell covers the grid.
        rows: Vec<Vec<Option<Cell>>>,
    },
}

#[derive(Serialize, Deserialize)]
struct Cell {
    header: bool,
    /// Columns and rows covered.
    span: [usize; 2],
    /// One per covered column, or none.
    widths: Option<Vec<u32>>,
    spacing: Option<String>,
    blocks: Vec<TextBlock>,
}

#[derive(Serialize, Deserialize)]
struct Run {
    #[serde(flatten)]
    content: RunContent,
    #[serde(default, skip_serializing_if = "RunMarks::is_plain")]
    marks: RunMarks,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
enum RunContent {
    Text(String),
    Formula(String),
    Break(bool),
    Mention {
        id: String,
        label: String,
    },
    #[serde(rename_all = "camelCase")]
    NoteLink {
        title: String,
        note_id: Option<String>,
        page_frame_id: Option<String>,
    },
    /// Something a newer version put there.
    Unknown(Vec<u8>),
}

#[derive(Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
struct RunMarks {
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    bold: bool,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    italic: bool,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    underline: bool,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    strike: bool,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    code: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    link: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    size: Option<u16>,
    #[serde(skip_serializing_if = "Option::is_none")]
    family: Option<String>,
    /// A palette index, only when reported.
    #[serde(skip_serializing_if = "Option::is_none")]
    color: Option<u8>,
    /// 0xRRGGBBAA or 0 for the theme's ink, only when written.
    #[serde(skip_serializing)]
    rgba: Option<u32>,
}

impl RunMarks {
    fn is_plain(&self) -> bool {
        *self == Self::default()
    }

    fn read(marks: &Marks) -> Self {
        let extra = marks.extra();
        let string = |s: &Option<std::sync::Arc<str>>| s.as_deref().map(str::to_owned);
        Self {
            bold: marks.bold,
            italic: marks.italic,
            underline: marks.underline,
            strike: marks.strike,
            code: marks.code,
            link: string(&extra.link),
            title: string(&extra.title),
            size: extra.size,
            family: string(&extra.family),
            color: extra.color,
            rgba: None,
        }
    }

    fn write(self, doc: &mut Document) -> Marks {
        let color = self.rgba.map(|rgba| color(doc, rgba));
        Marks {
            bold: self.bold,
            italic: self.italic,
            underline: self.underline,
            strike: self.strike,
            code: self.code,
            ..Marks::default()
        }
        .with(|e| {
            e.link = self.link.map(Into::into);
            e.title = self.title.map(Into::into);
            e.size = self.size;
            e.family = self.family.map(Into::into);
            e.color = color;
        })
    }
}

fn color(doc: &mut Document, rgba: u32) -> u8 {
    match rgba {
        0 => 0,
        rgba => doc.import_colors(&[rgba.to_be_bytes()])[0],
    }
}

fn read_runs(data: &NodeData) -> Vec<Run> {
    let mut out = Vec::new();
    let mut start = 0;
    for (len, marks) in data.runs() {
        let end = start + len;
        let marks = RunMarks::read(&marks);
        let mut push = |content| {
            out.push(Run {
                content,
                marks: marks.clone(),
            })
        };
        let mut at = start;
        for (offset, _) in data.text[start..end].match_indices(OBJECT) {
            let offset = start + offset;
            if offset > at {
                push(RunContent::Text(data.text[at..offset].into()));
            }
            let latex = data.objects.iter().find(|o| o.0 == offset);
            let inline = data.inline.iter().find(|o| o.0 == offset);
            push(match (latex, inline.map(|o| o.1.clone())) {
                (Some((_, latex)), _) => RunContent::Formula(latex.clone()),
                (_, Some(InlineObject::HardBreak)) => RunContent::Break(true),
                (_, Some(InlineObject::Mention { id, label })) => RunContent::Mention { id, label },
                (
                    _,
                    Some(InlineObject::NoteLink {
                        title,
                        note_id,
                        page_frame_id,
                    }),
                ) => RunContent::NoteLink {
                    title,
                    note_id,
                    page_frame_id,
                },
                (_, Some(InlineObject::Opaque(bytes))) => RunContent::Unknown(bytes),
                (None, None) => RunContent::Unknown(Vec::new()),
            });
            at = offset + 1;
        }
        if end > at {
            push(RunContent::Text(data.text[at..end].into()));
        }
        start = end;
    }
    out
}

/// Runs as a paragraph, the form core takes pasted text in.
fn write_runs(doc: &mut Document, runs: Vec<Run>) -> NodeData {
    let mut data = NodeData::new(Kind::Para);
    for run in runs {
        let at = data.text.len();
        let inline = match run.content {
            RunContent::Text(text) => {
                data.text.push_str(&text.replace(OBJECT, " "));
                None
            }
            RunContent::Formula(latex) => {
                data.text.push(OBJECT);
                data.objects.push((at, latex));
                None
            }
            RunContent::Break(_) => Some(InlineObject::HardBreak),
            RunContent::Mention { id, label } => Some(InlineObject::Mention { id, label }),
            RunContent::NoteLink {
                title,
                note_id,
                page_frame_id,
            } => Some(InlineObject::NoteLink {
                title,
                note_id,
                page_frame_id,
            }),
            RunContent::Unknown(bytes) => Some(InlineObject::Opaque(bytes)),
        };
        if let Some(inline) = inline {
            data.text.push(OBJECT);
            data.inline.push((at, inline));
        }
        let marks = run.marks.write(doc);
        data.marks.push((data.text.len() - at, marks));
    }
    data
}

fn read_block(data: &NodeData) -> TextBlock {
    let kind = match &data.kind {
        Kind::Para => NodeKind::Paragraph,
        Kind::Heading(level) => NodeKind::Heading { level: *level },
        Kind::Quote { callout } => NodeKind::Quote {
            callout: callout.clone(),
        },
        Kind::Bullet { level } => NodeKind::Bullet { level: *level },
        Kind::Ordered { level, start } => NodeKind::Ordered {
            level: *level,
            start: *start,
        },
        Kind::Task { level, checked } => NodeKind::Task {
            level: *level,
            checked: *checked,
        },
        Kind::Code { lang, id } => NodeKind::Code {
            lang: lang.clone(),
            id: *id,
        },
        Kind::Math => NodeKind::Math,
        Kind::Mermaid => NodeKind::Mermaid,
        Kind::Figure {
            src,
            alt,
            width,
            aspect,
            caption,
        } => NodeKind::Figure {
            src: src.clone(),
            alt: alt.clone(),
            width: *width,
            aspect: *aspect,
            caption: read_runs(caption),
        },
        Kind::Rule => NodeKind::Rule,
        Kind::Break => NodeKind::Break,
        Kind::Table(table) => read_table(table),
    };
    TextBlock {
        kind,
        runs: read_runs(data),
    }
}

fn read_table(table: &Table) -> NodeKind {
    let cell = |row: usize, column: usize| {
        if table.anchor(row, column) != (row, column) {
            return None;
        }
        let span = table.span(row, column);
        let widths: Vec<u32> = (column..column + span[0])
            .map(|c| table.width(row, c).unwrap_or(0))
            .collect();
        Some(Cell {
            header: table.is_header(row, column),
            span,
            widths: widths.iter().any(|w| *w > 0).then_some(widths),
            spacing: (table.data(row, column))
                .and_then(|d| d.spacing)
                .map(|s| s.as_str().into()),
            blocks: table.blocks(row, column).iter().map(read_block).collect(),
        })
    };
    NodeKind::Table {
        ratios: (!table.ratios.is_empty()).then(|| table.ratios.clone()),
        rows: (0..table.row_count())
            .map(|row| {
                (0..table.columns.len())
                    .map(|column| cell(row, column))
                    .collect()
            })
            .collect(),
    }
}

fn write_kind(doc: &mut Document, kind: NodeKind) -> Kind {
    match kind {
        NodeKind::Paragraph => Kind::Para,
        NodeKind::Heading { level } => Kind::Heading(level),
        NodeKind::Quote { callout } => Kind::Quote { callout },
        NodeKind::Bullet { level } => Kind::Bullet { level },
        NodeKind::Ordered { level, start } => Kind::Ordered { level, start },
        NodeKind::Task { level, checked } => Kind::Task { level, checked },
        NodeKind::Code { lang, id } => Kind::Code {
            lang,
            // A block copied into a cell must not take the id, and with it the card, of the one it copies.
            id: id.filter(|id| !pages(doc).any(|(_, nodes)| nodes.iter().any(|n| n.id == *id))),
        },
        NodeKind::Math => Kind::Math,
        NodeKind::Mermaid => Kind::Mermaid,
        NodeKind::Figure {
            src,
            alt,
            width,
            aspect,
            caption,
        } => Kind::Figure {
            src,
            alt,
            width: width.filter(|w| *w < 1.),
            aspect,
            caption: Box::new(write_runs(doc, caption)),
        },
        NodeKind::Rule => Kind::Rule,
        NodeKind::Break => Kind::Break,
        NodeKind::Table { ratios, rows } => Kind::Table(Box::new(write_table(doc, ratios, rows))),
    }
}

fn write_block(doc: &mut Document, block: TextBlock) -> NodeData {
    let kind = write_kind(doc, block.kind);
    let text = write_runs(doc, block.runs);
    if kind.is_rich() {
        NodeData { kind, ..text }
    } else {
        text.retarget(&kind)
    }
}

fn write_table(
    doc: &mut Document,
    ratios: Option<Vec<f64>>,
    rows: Vec<Vec<Option<Cell>>>,
) -> Table {
    let columns = rows.iter().map(Vec::len).max().unwrap_or(1);
    let mut table = Table::blank(rows.len().saturating_sub(1), columns);
    table.head.clear();
    table.ratios = ratios.filter(|r| r.len() == columns).unwrap_or_default();
    for (r, row) in rows.into_iter().enumerate() {
        let header = row.iter().flatten().all(|cell| cell.header);
        if header {
            table.head.push(r);
        }
        for (c, cell) in row.into_iter().enumerate() {
            let Some(cell) = cell else { continue };
            let mut content = NodeData::new(Kind::Para);
            let mut kinds = Vec::new();
            for block in cell.blocks {
                let block = write_block(doc, block);
                if !kinds.is_empty() {
                    content.append(&NodeData::plain(Kind::Para, "\n"));
                }
                kinds.push((content.text.len(), block.kind.clone()));
                content.append(&block);
            }
            let text = if r == 0 {
                &mut table.header[c]
            } else {
                &mut table.rows[r - 1][c]
            };
            text.clone_from(&content.text);
            let mut kinds = kinds.into_iter();
            let mut data = CellData::new(r, c);
            data.header = (cell.header != header).then_some(cell.header);
            data.span = cell.span;
            data.spacing = cell.spacing.as_deref().and_then(LineSpacing::parse);
            data.runs = content.marks;
            data.objects = content.objects;
            data.inline = content.inline;
            data.kind = kinds.next().map(|k| k.1).filter(|k| *k != Kind::Para);
            data.breaks = kinds.map(|(at, kind)| (at - 1, kind)).collect();
            if data != CellData::new(r, c) {
                table.cells.push(data);
            }
            let widths = cell.widths.into_iter().flatten().enumerate();
            table
                .widths
                .extend(widths.filter(|w| w.1 > 0).map(|(i, w)| (r, c + i, w)));
        }
    }
    table
}

#[wasm_bindgen]
impl Canvas {
    /// Points the output cards of the code block `old` at `node` on `page`, unless another block still
    /// has the id `old`. False when no card moved, as when it is locked.
    #[wasm_bindgen(js_name = relinkOutput)]
    pub fn relink_output(&mut self, old: &str, page: &str, node: &str) -> bool {
        let (Some(old), Some(page), Some(node)) = (parse_id(old), parse_id(page), parse_id(node))
        else {
            return false;
        };
        // A cell block keeps its id when it moves, so its own page may hold it.
        let held = pages(&self.doc)
            .any(|(id, nodes)| (id != page || old != node) && code::find(nodes, old).is_some());
        if held {
            return false;
        }
        let blocks = self.doc.layers().iter().flat_map(|l| self.doc.blocks(l.id));
        let cards: Vec<_> = blocks
            .filter_map(|block| match &block.kind {
                BlockKind::CodeOutput {
                    source:
                        OutputSource::Live {
                            frame,
                            node: linked,
                            placement,
                        },
                    sizing,
                } if *linked == old && (*frame, *linked) != (page, node) => Some((
                    block.id,
                    BlockKind::CodeOutput {
                        source: OutputSource::Live {
                            frame: page,
                            node,
                            placement: *placement,
                        },
                        sizing: *sizing,
                    },
                )),
                _ => None,
            })
            .collect();
        let mut moved = false;
        for (id, kind) in cards {
            if !self.doc.is_locked(&ElementHandle::Block(id)) {
                self.doc.set_kind(id, kind);
                moved = true;
            }
        }
        moved
    }
}

/// One change to a page. `node` counts nodes at the time the change is made; offsets are in UTF-16
/// code units, an inline object being one.
#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "camelCase")]
enum PageEdit {
    Insert {
        node: usize,
        data: PageNode,
    },
    Remove {
        node: usize,
    },
    Move {
        node: usize,
        to: usize,
    },
    Spacing {
        node: usize,
        value: Option<String>,
    },
    /// Not an undo step.
    Aspect {
        node: usize,
        value: f32,
    },
    Kind {
        #[serde(flatten)]
        at: Place,
        kind: NodeKind,
    },
    Replace {
        #[serde(flatten)]
        at: Place,
        from: usize,
        to: usize,
        runs: Vec<Run>,
    },
    Format {
        #[serde(flatten)]
        at: Place,
        from: usize,
        to: usize,
        marks: Vec<MarkChange>,
    },
    Formula {
        #[serde(flatten)]
        at: Place,
        from: usize,
        latex: String,
    },
    InsertRow {
        node: usize,
        row: usize,
    },
    RemoveRow {
        node: usize,
        row: usize,
    },
    InsertColumn {
        node: usize,
        column: usize,
    },
    RemoveColumn {
        node: usize,
        column: usize,
    },
    Ratios {
        node: usize,
        ratios: Vec<f64>,
    },
    CellSpacing {
        node: usize,
        cell: [usize; 2],
        value: Option<String>,
    },
    /// Replaces the cells from the top left on, merges included.
    PasteCells {
        node: usize,
        table: NodeKind,
    },
    InsertBlock {
        #[serde(flatten)]
        at: Place,
        data: TextBlock,
    },
    RemoveBlock {
        #[serde(flatten)]
        at: Place,
    },
}

/// A node, or a block of a table cell given as row and column.
#[derive(Clone, Copy, Serialize, Deserialize)]
pub(crate) struct Place {
    pub node: usize,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cell: Option<[usize; 2]>,
    #[serde(default)]
    pub block: usize,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
enum MarkChange {
    Bold(bool),
    Italic(bool),
    Underline(bool),
    Strike(bool),
    Code(bool),
    Link(Option<String>),
    Size(Option<u16>),
    Family(Option<String>),
    Rgba(Option<u32>),
}

impl MarkChange {
    fn edit(self, doc: &mut Document) -> MarkEdit {
        match self {
            Self::Bold(on) => MarkEdit::Bold(on),
            Self::Italic(on) => MarkEdit::Italic(on),
            Self::Underline(on) => MarkEdit::Underline(on),
            Self::Strike(on) => MarkEdit::Strike(on),
            Self::Code(on) => MarkEdit::Code(on),
            Self::Link(href) => MarkEdit::Link(href.map(Into::into)),
            Self::Size(size) => MarkEdit::Size(size),
            Self::Family(family) => MarkEdit::Family(family.map(Into::into)),
            Self::Rgba(rgba) => MarkEdit::Color(rgba.map(|rgba| color(doc, rgba))),
        }
    }
}

pub(crate) struct CellBlock {
    column: String,
    kind: Kind,
    /// Byte offset of the block in the cell's text.
    pub start: usize,
    pub text: String,
    count: usize,
}

fn is_source(kind: &Kind) -> bool {
    matches!(kind, Kind::Code { .. } | Kind::Math | Kind::Mermaid)
}

pub(crate) fn byte_at(text: &str, utf16: usize) -> Option<usize> {
    let mut left = utf16;
    for (at, c) in text.char_indices() {
        if left == 0 {
            return Some(at);
        }
        left = left.checked_sub(c.len_utf16())?;
    }
    (left == 0).then_some(text.len())
}

pub(crate) fn utf16_len(text: &str) -> usize {
    text.encode_utf16().count()
}

fn pages(doc: &Document) -> impl Iterator<Item = (Id, &[Node])> {
    let blocks = doc.layers().iter().flat_map(|l| doc.blocks(l.id));
    blocks.map(|b| (b.id, doc.nodes(b.id)))
}

pub(crate) fn node(doc: &Document, page: Id, index: usize) -> Option<&Node> {
    doc.nodes(page).get(index)
}

fn pos(doc: &Document, page: Id, at: Place, utf16: usize) -> Option<Pos> {
    Some(Pos {
        node: at.node,
        at: byte_at(&node(doc, page, at.node)?.text, utf16)?,
    })
}

fn table(doc: &Document, page: Id, index: usize) -> Option<&Table> {
    match &node(doc, page, index)?.kind {
        Kind::Table(table) => Some(table),
        _ => None,
    }
}

fn column(doc: &Document, page: Id, index: usize, column: usize) -> Option<String> {
    table(doc, page, index)?.columns.get(column).cloned()
}

pub(crate) fn cell_block(doc: &Document, page: Id, at: Place) -> Option<CellBlock> {
    let table = table(doc, page, at.node)?;
    let [row, column] = at.cell?;
    let blocks = table.blocks(row, column);
    let block = blocks.get(at.block)?;
    Some(CellBlock {
        column: table.columns.get(column)?.clone(),
        kind: block.kind.clone(),
        start: blocks[..at.block].iter().map(|b| b.text.len() + 1).sum(),
        text: block.text.clone(),
        count: blocks.len(),
    })
}

fn apply(doc: &mut Document, page: Id, edit: PageEdit) -> Option<()> {
    match edit {
        PageEdit::Insert { node, data } => {
            let spacing = data.spacing.as_deref().and_then(LineSpacing::parse);
            let block = write_block(doc, data.block);
            doc.insert_node(page, node, block)?;
            if spacing.is_some() {
                doc.set_node_line_spacing(page, node, spacing)?;
            }
            Some(())
        }
        PageEdit::Remove { node } => doc.remove_node(page, node),
        PageEdit::Move { node, to } => doc.move_node(page, node, to),
        PageEdit::Spacing { node, value } => {
            let value = value.as_deref().and_then(LineSpacing::parse);
            doc.set_node_line_spacing(page, node, value)
        }
        PageEdit::Aspect { node, value } => doc.set_figure_aspect(page, node, value),
        PageEdit::Kind { at, kind } => set_kind(doc, page, at, kind),
        PageEdit::Replace { at, from, to, runs } => replace(doc, page, at, from, to, runs),
        PageEdit::Format {
            at,
            from,
            to,
            marks,
        } => {
            for change in marks {
                let edit = change.edit(doc);
                if let Some(cell) = at.cell {
                    let block = cell_block(doc, page, at)?;
                    let from = block.start + byte_at(&block.text, from)?;
                    let to = block.start + byte_at(&block.text, to)?;
                    let col = &block.column;
                    doc.format_table_cell(page, at.node, cell[0], col, from..to, &edit)?;
                } else {
                    let (from, to) = (pos(doc, page, at, from)?, pos(doc, page, at, to)?);
                    doc.set_marks(page, from, to, &edit)?;
                }
            }
            Some(())
        }
        PageEdit::Formula { at, from, latex } => {
            let Some([row, _]) = at.cell else {
                let offset = byte_at(&node(doc, page, at.node)?.text, from)?;
                return doc.set_object(page, at.node, offset, &latex);
            };
            let block = cell_block(doc, page, at)?;
            let offset = block.start + byte_at(&block.text, from)?;
            doc.set_table_cell_object(page, at.node, row, &block.column, offset, &latex)
        }
        PageEdit::InsertRow { node, row } => doc.table_add_row(page, node, row),
        PageEdit::RemoveRow { node, row } => doc.table_remove_row(page, node, row),
        PageEdit::InsertColumn { node, column } => doc.table_add_col(page, node, column).map(drop),
        PageEdit::RemoveColumn { node, column: at } => {
            let id = column(doc, page, node, at)?;
            doc.table_remove_col(page, node, &id)
        }
        PageEdit::Ratios { node, ratios } => doc.set_table_ratios(page, node, &ratios),
        PageEdit::CellSpacing { node, cell, value } => {
            let value = value.as_deref().and_then(LineSpacing::parse);
            doc.set_table_spacing(page, node, &[(cell[0], cell[1])], value)
        }
        PageEdit::PasteCells { node, table } => {
            let Kind::Table(table) = write_kind(doc, table) else {
                return None;
            };
            doc.paste_table_cells(page, node, (0, 0), &table)
        }
        PageEdit::InsertBlock { at, data } => insert_block(doc, page, at, data),
        PageEdit::RemoveBlock { at } => remove_block(doc, page, at),
    }
}

fn set_kind(doc: &mut Document, page: Id, at: Place, kind: NodeKind) -> Option<()> {
    let kind = write_kind(doc, kind);
    if let Some([row, _]) = at.cell {
        let block = cell_block(doc, page, at)?;
        let (col, start) = (&block.column, block.start);
        return doc.set_table_cell_kind(page, at.node, row, col, start, &kind);
    }
    let had_text = node(doc, page, at.node)?.kind.is_text();
    if doc.set_node_kind(page, at.node, kind.clone()).is_none()
        && node(doc, page, at.node)?.kind != kind
    {
        return None;
    }
    // A node without text keeps what it held before, which must not come back.
    let left = node(doc, page, at.node)?.text.len();
    if !had_text && left > 0 {
        let pos = |offset| Pos {
            node: at.node,
            at: offset,
        };
        doc.delete(page, pos(0), pos(left))?;
    }
    Some(())
}

fn replace(
    doc: &mut Document,
    page: Id,
    at: Place,
    from: usize,
    to: usize,
    runs: Vec<Run>,
) -> Option<()> {
    let data = write_runs(doc, runs);
    if let Some([row, _]) = at.cell {
        let block = cell_block(doc, page, at)?;
        let from = block.start + byte_at(&block.text, from)?;
        let to = block.start + byte_at(&block.text, to)?;
        let col = &block.column;
        return if data.text.is_empty() || is_source(&block.kind) {
            let text = data.retarget(&Kind::Math).text;
            doc.edit_table_cell(page, at.node, row, col, from..to, &text)
        } else {
            doc.replace_table_cell(page, at.node, row, col, from..to, &[data])
                .map(drop)
        };
    }
    let (from, to) = (pos(doc, page, at, from)?, pos(doc, page, at, to)?);
    let data = if data.text.is_empty() {
        Vec::new()
    } else {
        vec![data]
    };
    doc.paste_nodes(page, from, to, data).map(drop)
}

fn insert_block(doc: &mut Document, page: Id, at: Place, data: TextBlock) -> Option<()> {
    let row = at.cell?[0];
    if at.block == 0 {
        let first = cell_block(doc, page, at)?;
        let col = &first.column;
        doc.split_table_cell(page, at.node, row, col, 0, &first.kind)?;
    } else {
        let before = Place {
            block: at.block - 1,
            ..at
        };
        let before = cell_block(doc, page, before)?;
        let end = before.start + before.text.len();
        let col = &before.column;
        doc.split_table_cell(page, at.node, row, col, end, &Kind::Para)?;
    }
    set_kind(doc, page, at, data.kind)?;
    if data.runs.is_empty() {
        return Some(());
    }
    replace(doc, page, at, 0, 0, data.runs)
}

fn remove_block(doc: &mut Document, page: Id, at: Place) -> Option<()> {
    let row = at.cell?[0];
    let block = cell_block(doc, page, at)?;
    let end = block.start + block.text.len();
    let col = &block.column;
    if at.block > 0 {
        return doc.edit_table_cell(page, at.node, row, col, block.start - 1..end, "");
    }
    if block.count == 1 {
        return None;
    }
    // The next block's kind is on the break that goes, so the first block takes it.
    let next = cell_block(doc, page, Place { block: 1, ..at })?.kind;
    doc.edit_table_cell(page, at.node, row, col, 0..end + 1, "")?;
    doc.set_table_cell_kind(page, at.node, row, col, 0, &next)
}

#[derive(Serialize)]
struct PageChange {
    /// Every node in order, when that changed.
    #[serde(skip_serializing_if = "Option::is_none")]
    order: Option<Vec<Id>>,
    /// Added and changed nodes.
    nodes: Vec<PageNode>,
}

#[wasm_bindgen]
impl Canvas {
    /// What changed in the text of a page since the last call, as JSON, or nothing. The first call
    /// describes the whole page. See `PageChange` in the editor package.
    #[wasm_bindgen(js_name = takePageChange)]
    pub fn take_page_change(&mut self, page: &str) -> Option<String> {
        let page = parse_id(page)?;
        let nodes = self.doc.nodes(page);
        let now: Vec<(Id, u64)> = nodes.iter().map(|n| (n.id, n.rev)).collect();
        let first = !self.pages.contains_key(&page);
        let seen = self.pages.entry(page).or_default();
        if !first && *seen == now {
            return None;
        }
        let reordered = first || !seen.iter().map(|n| n.0).eq(now.iter().map(|n| n.0));
        let old: HashMap<Id, u64> = seen.drain(..).collect();
        let change = PageChange {
            order: reordered.then(|| now.iter().map(|n| n.0).collect()),
            nodes: nodes
                .iter()
                .filter(|n| old.get(&n.id) != Some(&n.rev))
                .map(|n| PageNode {
                    id: Some(n.id),
                    block: read_block(&n.data()),
                    spacing: n.style.iter().find_map(|(key, value)| match value {
                        Prop::Str(value) if key == Node::LINE_SPACING => Some(value.clone()),
                        _ => None,
                    }),
                })
                .collect(),
        };
        *seen = now;
        serde_json::to_string(&change).ok()
    }

    /// Makes the next `takePageChange` describe the whole page again.
    #[wasm_bindgen(js_name = forgetPage)]
    pub fn forget_page(&mut self, page: &str) {
        if let Some(page) = parse_id(page) {
            self.pages.remove(&page);
        }
    }

    /// Makes `edits` in order, stopping at the first one refused. False then.
    #[wasm_bindgen(js_name = editPage)]
    pub fn edit_page(&mut self, page: &str, edits: &str) -> Result<bool, JsError> {
        let edits: Vec<PageEdit> = serde_json::from_str(edits).map_err(crate::error)?;
        let Some(page) = parse_id(page) else {
            return Ok(false);
        };
        Ok(edits
            .into_iter()
            .all(|edit| apply(&mut self.doc, page, edit).is_some()))
    }
}
