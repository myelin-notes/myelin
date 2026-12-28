//! Render a display-list request into PDF bytes with krilla.

use std::sync::Arc;

use base64::Engine;
use krilla::color::rgb;
use krilla::geom::{PathBuilder, Point, Size, Transform};
use krilla::image::Image;
use krilla::num::NormalizedF32;
use krilla::page::PageSettings;
use krilla::paint::{Fill, LineCap, LineJoin, Stroke, StrokeDash};
use krilla::pdf::{Pdf, PdfDocument};
use krilla::surface::Surface;
use krilla::text::TextDirection;
use krilla::Document;

use super::contract::{ExportKind, ExportPage, PageItem, PageRef, PdfExportRequest};
use super::fonts::FontRegistry;

/// CSS px per PDF point. The webview drives the `opsz` (optical size) axis off the
/// CSS px font-size (`font-optical-sizing: auto`), so the embedded font instance must
/// be selected with the px-equivalent size, not the point size, to match advances.
const PX_PER_PT: f32 = 96.0 / 72.0;

pub fn render(req: PdfExportRequest) -> Result<Vec<u8>, String> {
    let images = decode_images(&req.images_b64)?;
    let pdfs = decode_pdfs(&req.pdfs_b64)?;
    let mut fonts = FontRegistry::new(decode_fonts(&req.fonts_b64)?);
    let mut document = Document::new();

    match req.kind {
        ExportKind::Pageframe | ExportKind::Canvas => {
            for page in &req.pages {
                render_page(&mut document, &mut fonts, &images, &pdfs, page, None, None)?;
            }
        }
        ExportKind::PdfElement => {
            let pdf_b64 = req
                .original_pdf_b64
                .as_ref()
                .ok_or("pdfElement export missing original PDF")?;
            let pdf_bytes = b64_decode(pdf_b64)?;
            let pdf =
                Pdf::new(pdf_bytes).map_err(|e| format!("failed to parse original PDF: {e:?}"))?;
            let pdf_doc = PdfDocument::new(Arc::new(pdf));
            let map = req
                .page_map
                .as_ref()
                .ok_or("pdfElement export missing pageMap")?;

            for (i, page) in req.pages.iter().enumerate() {
                let bg_idx = match map.get(i) {
                    Some(PageRef::Index(idx)) => Some(*idx),
                    _ => None,
                };
                render_page(
                    &mut document,
                    &mut fonts,
                    &images,
                    &pdfs,
                    page,
                    Some(&pdf_doc),
                    bg_idx,
                )?;
            }
        }
    }

    document
        .finish()
        .map_err(|e| format!("failed to serialize PDF: {e:?}"))
}

fn render_page(
    document: &mut Document,
    fonts: &mut FontRegistry,
    images: &[Image],
    pdfs: &[PdfDocument],
    page: &ExportPage,
    pdf_doc: Option<&PdfDocument>,
    bg_idx: Option<usize>,
) -> Result<(), String> {
    let size = Size::from_wh(page.width_pt, page.height_pt).ok_or("invalid page size")?;
    let mut pg = document.start_page_with(PageSettings::new(size));
    let mut surface = pg.surface();

    if let (Some(pdf), Some(idx)) = (pdf_doc, bg_idx) {
        match page.background {
            Some(bg) => {
                let bg_size = Size::from_wh(bg.w, bg.h).ok_or("invalid background size")?;
                surface.push_transform(&Transform::from_translate(bg.x, bg.y));
                surface.draw_pdf_page(pdf, bg_size, idx);
                surface.pop();
            }
            None => surface.draw_pdf_page(pdf, size, idx),
        }
    }

    for item in &page.items {
        draw_item(&mut surface, fonts, images, pdfs, item)?;
    }

    surface.finish();
    pg.finish();
    Ok(())
}

fn draw_item(
    surface: &mut Surface,
    fonts: &mut FontRegistry,
    images: &[Image],
    pdfs: &[PdfDocument],
    item: &PageItem,
) -> Result<(), String> {
    match item {
        PageItem::Text {
            x,
            baseline_y,
            text,
            font,
            weight,
            italic,
            size_pt,
            color,
            opacity,
        } => {
            let f = fonts
                .get(*font, *italic, *weight, *size_pt * PX_PER_PT)
                .ok_or("failed to load font instance")?;
            surface.set_stroke(None);
            surface.set_fill(Some(fill(*color, *opacity)));
            surface.draw_text(
                Point::from_xy(*x, *baseline_y),
                f,
                *size_pt,
                text,
                false,
                TextDirection::Auto,
            );
        }
        PageItem::Rect {
            x,
            y,
            w,
            h,
            fill: fill_c,
            stroke: stroke_c,
            line_width,
            opacity,
        } => {
            let mut pb = PathBuilder::new();
            pb.move_to(*x, *y);
            pb.line_to(*x + *w, *y);
            pb.line_to(*x + *w, *y + *h);
            pb.line_to(*x, *y + *h);
            pb.close();
            if let Some(path) = pb.finish() {
                paint_path(
                    surface,
                    &path,
                    *fill_c,
                    *stroke_c,
                    *line_width,
                    None,
                    *opacity,
                    false,
                );
            }
        }
        PageItem::Line {
            x1,
            y1,
            x2,
            y2,
            color,
            width,
        } => {
            let mut pb = PathBuilder::new();
            pb.move_to(*x1, *y1);
            pb.line_to(*x2, *y2);
            if let Some(path) = pb.finish() {
                paint_path(
                    surface,
                    &path,
                    None,
                    Some(*color),
                    Some(*width),
                    None,
                    None,
                    false,
                );
            }
        }
        PageItem::Path {
            pts,
            starts,
            closed,
            fill: fill_c,
            stroke: stroke_c,
            line_width,
            dash,
            opacity,
        } => {
            if let Some(path) = build_path(pts, starts, *closed) {
                paint_path(
                    surface,
                    &path,
                    *fill_c,
                    *stroke_c,
                    *line_width,
                    dash.as_deref(),
                    *opacity,
                    true,
                );
            }
        }
        PageItem::Image {
            x,
            y,
            w,
            h,
            image_ref,
            rotation,
        } => {
            let image = images
                .get(*image_ref)
                .ok_or("image_ref out of range")?
                .clone();
            let size = Size::from_wh(*w, *h).ok_or("invalid image size")?;
            surface.push_transform(&Transform::from_rotate_at(
                *rotation,
                x + w / 2.0,
                y + h / 2.0,
            ));
            surface.push_transform(&Transform::from_translate(*x, *y));
            surface.draw_image(image, size);
            surface.pop();
            surface.pop();
        }
        PageItem::PdfPage {
            x,
            y,
            w,
            h,
            pdf_ref,
            page_index,
        } => {
            let pdf = pdfs.get(*pdf_ref).ok_or("pdf_ref out of range")?;
            let size = Size::from_wh(*w, *h).ok_or("invalid pdf page size")?;
            surface.push_transform(&Transform::from_translate(*x, *y));
            surface.draw_pdf_page(pdf, size, *page_index);
            surface.pop();
        }
    }
    Ok(())
}

fn paint_path(
    surface: &mut Surface,
    path: &krilla::geom::Path,
    fill_c: Option<[u8; 3]>,
    stroke_c: Option<[u8; 3]>,
    line_width: Option<f32>,
    dash: Option<&[f32]>,
    opacity: Option<f32>,
    round: bool,
) {
    if let Some(c) = fill_c {
        surface.set_stroke(None);
        surface.set_fill(Some(fill(c, opacity)));
        surface.draw_path(path);
    }
    if let Some(c) = stroke_c {
        surface.set_fill(None);
        surface.set_stroke(Some(Stroke {
            paint: rgb::Color::new(c[0], c[1], c[2]).into(),
            width: line_width.unwrap_or(1.0),
            opacity: norm(opacity),
            line_cap: if round { LineCap::Round } else { LineCap::Butt },
            line_join: if round {
                LineJoin::Round
            } else {
                LineJoin::Miter
            },
            dash: dash.map(|array| StrokeDash {
                array: array.to_vec(),
                offset: 0.0,
            }),
            ..Default::default()
        }));
        surface.draw_path(path);
    }
}

fn build_path(pts: &[f32], starts: &[usize], closed: bool) -> Option<krilla::geom::Path> {
    if pts.len() < 4 {
        return None;
    }
    let mut pb = PathBuilder::new();
    for (i, &[x, y]) in pts.as_chunks::<2>().0.iter().enumerate() {
        if i > 0 && starts.binary_search(&i).is_err() {
            pb.line_to(x, y);
            continue;
        }
        if i > 0 && closed {
            pb.close();
        }
        pb.move_to(x, y);
    }
    if closed {
        pb.close();
    }
    pb.finish()
}

fn fill(color: [u8; 3], opacity: Option<f32>) -> Fill {
    Fill {
        paint: rgb::Color::new(color[0], color[1], color[2]).into(),
        opacity: norm(opacity),
        rule: Default::default(),
    }
}

fn norm(opacity: Option<f32>) -> NormalizedF32 {
    NormalizedF32::new(opacity.unwrap_or(1.0).clamp(0.0, 1.0)).unwrap_or(NormalizedF32::ONE)
}

fn decode_images(images_b64: &[String]) -> Result<Vec<Image>, String> {
    images_b64
        .iter()
        .map(|b| {
            let bytes = b64_decode(b)?;
            Image::from_png(bytes.into(), false).map_err(|e| format!("failed to decode PNG: {e}"))
        })
        .collect()
}

fn decode_fonts(fonts_b64: &[String]) -> Result<Vec<krilla::Data>, String> {
    fonts_b64
        .iter()
        .map(|b| Ok(b64_decode(b)?.into()))
        .collect()
}

fn decode_pdfs(pdfs_b64: &[String]) -> Result<Vec<PdfDocument>, String> {
    pdfs_b64
        .iter()
        .map(|b| {
            let bytes = b64_decode(b)?;
            let pdf = Pdf::new(bytes).map_err(|e| format!("failed to parse PDF source: {e:?}"))?;
            Ok(PdfDocument::new(Arc::new(pdf)))
        })
        .collect()
}

fn b64_decode(s: &str) -> Result<Vec<u8>, String> {
    base64::engine::general_purpose::STANDARD
        .decode(s)
        .map_err(|e| format!("invalid base64: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pdf_element_page_grows_around_its_original() {
        let original = render(
            serde_json::from_value(serde_json::json!({
                "kind": "canvas",
                "pages": [{"widthPt": 100, "heightPt": 100, "items": []}]
            }))
            .unwrap(),
        )
        .unwrap();
        let request: PdfExportRequest = serde_json::from_value(serde_json::json!({
            "kind": "pdfElement",
            "pages": [{
                "widthPt": 150,
                "heightPt": 120,
                "items": [],
                "background": {"x": 50, "y": 20, "w": 100, "h": 100}
            }],
            "pageMap": [0],
            "originalPdfB64": base64::engine::general_purpose::STANDARD.encode(&original),
        }))
        .unwrap();
        let bytes = render(request).unwrap();
        let text = String::from_utf8_lossy(&bytes);
        assert!(text.contains("/MediaBox[0 0 150 120]"), "{text}");
    }

    #[test]
    fn overlapping_outlines_of_one_path_fill_together() {
        let bytes = render(
            serde_json::from_value(serde_json::json!({
                "kind": "canvas",
                "pages": [{"widthPt": 100, "heightPt": 80, "items": [{
                    "t": "path",
                    "pts": [10, 10, 40, 10, 40, 30, 10, 30, 20, 20, 50, 20, 50, 40, 20, 40],
                    "starts": [0, 4],
                    "closed": true,
                    "fill": [255, 0, 0]
                }]}]
            }))
            .unwrap(),
        )
        .unwrap();
        let start = bytes.windows(7).position(|w| w == b"stream\n").unwrap() + 7;
        let mut content = String::new();
        std::io::Read::read_to_string(
            &mut flate2::read::ZlibDecoder::new(&bytes[start..]),
            &mut content,
        )
        .unwrap();
        // Flipped to the page's top-left corner, then both outlines in one nonzero fill: `f*`
        // would leave their overlap empty.
        assert_eq!(
            content.split_whitespace().collect::<Vec<_>>().join(" "),
            "q 1 0 0 -1 0 80 cm 1 0 0 rg \
             10 10 m 40 10 l 40 30 l 10 30 l h \
             20 20 m 50 20 l 50 40 l 20 40 l h f Q"
        );
    }
}
