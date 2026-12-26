use myelin_core::{
    pen::{Pen as Nib, StrokeBuilder},
    stroke::{Geometry, HIGHLIGHT, Sample, from_pen_points},
};
use wasm_bindgen::prelude::*;

use crate::{Canvas, changes::stroke, outline::Outline, parse_id};

#[wasm_bindgen]
pub struct PenOptions {
    /// World units.
    pub width: f32,
    pub pressure: bool,
    /// 0 is raw input, 10 the smoothest.
    pub stabilization: f32,
    pub dashed: bool,
    pub highlight: bool,
}

#[wasm_bindgen]
impl PenOptions {
    #[wasm_bindgen(constructor)]
    pub fn new(
        width: f32,
        pressure: bool,
        stabilization: f32,
        dashed: bool,
        highlight: bool,
    ) -> Self {
        Self {
            width,
            pressure,
            stabilization,
            dashed,
            highlight,
        }
    }
}

/// A stroke being drawn. Nothing reaches the canvas until `Canvas.commitStroke`.
#[wasm_bindgen]
pub struct LiveStroke(StrokeBuilder);

#[wasm_bindgen]
impl LiveStroke {
    #[wasm_bindgen(constructor)]
    pub fn new(options: &PenOptions, first_pressure: f32) -> Self {
        Self(StrokeBuilder::new(
            Nib {
                width: options.width,
                pressure: options.pressure,
                // The native app's slider uses the same factor.
                streamline_px: options.stabilization * 0.6,
                dashed: options.dashed,
                color: if options.highlight { HIGHLIGHT } else { 0 },
            },
            first_pressure,
        ))
    }

    /// World coordinates. Predicted points are dropped again when the next real one arrives.
    pub fn point(&mut self, x: f32, y: f32, pressure: f32, zoom: f32, predicted: bool) {
        self.0.point([x, y], pressure, zoom, predicted);
    }

    pub fn outline(&self, tolerance: f32) -> StrokeOutline {
        let pen = self.0.pen();
        let points: Vec<_> = self.0.points().copied().collect();
        let line = from_pen_points(&points, pen.color, pen.dashed.then_some(pen.width));
        line.map_or_else(
            || StrokeOutline {
                outline: Outline::default(),
                color: pen.color,
            },
            |line| StrokeOutline::new(&line, tolerance),
        )
    }
}

/// Closed polygons, to be filled together with the nonzero rule.
#[wasm_bindgen]
pub struct StrokeOutline {
    outline: Outline,
    color: u8,
}

impl StrokeOutline {
    fn new(line: &Geometry, tolerance: f32) -> Self {
        Self {
            outline: Outline::new(line, tolerance),
            color: line.samples().next().map_or(0, |s| s.color),
        }
    }
}

#[wasm_bindgen]
impl StrokeOutline {
    /// The palette index; 0 is the theme's ink.
    #[wasm_bindgen(getter)]
    pub fn color(&self) -> u8 {
        self.color & !HIGHLIGHT
    }

    #[wasm_bindgen(getter)]
    pub fn highlight(&self) -> bool {
        self.color & HIGHLIGHT != 0
    }

    /// x and y alternating, in world units.
    #[wasm_bindgen(js_name = takePoints)]
    pub fn take_points(&mut self) -> Vec<f32> {
        std::mem::take(&mut self.outline.points)
    }

    /// The index of each polygon's first point.
    #[wasm_bindgen(js_name = takeStarts)]
    pub fn take_starts(&mut self) -> Vec<u32> {
        std::mem::take(&mut self.outline.starts)
    }
}

#[wasm_bindgen]
impl Canvas {
    /// Adds the stroke in the colour `rgba` (0xRRGGBBAA), or in the theme's ink without one.
    /// Returns its id, or nothing when the layer is locked or missing.
    #[wasm_bindgen(js_name = commitStroke)]
    pub fn commit_stroke(
        &mut self,
        layer: &str,
        stroke: LiveStroke,
        rgba: Option<u32>,
    ) -> Option<String> {
        let layer = parse_id(layer)?;
        let mut builder = stroke.0;
        if let Some(rgba) = rgba {
            let flag = builder.pen().color & HIGHLIGHT;
            builder.set_color(self.doc.declare_color(rgba.to_be_bytes()) | flag);
        }
        let (record, _) = builder.finish_record()?;
        let id = self.doc.add_stroke_geometry(layer, &record)?;
        Some(id.to_string())
    }

    /// Ink attached to a page comes back relative to its anchor point, all other ink in world units.
    #[wasm_bindgen(js_name = strokeOutline)]
    pub fn stroke_outline(&self, id: &str, tolerance: f32) -> Option<StrokeOutline> {
        let line = stroke(&self.doc, parse_id(id)?)?;
        Some(StrokeOutline::new(&line, tolerance))
    }

    /// The centreline in the outline's coordinates: x, y, radius, and 1 where the point continues a run
    /// or 0 where it starts one.
    #[wasm_bindgen(js_name = strokeSamples)]
    pub fn stroke_samples(&self, id: &str) -> Option<Vec<f32>> {
        let line = stroke(&self.doc, parse_id(id)?)?;
        let sample = |s: Sample| {
            let [x, y, r] = s.point;
            [x, y, r, f32::from(u8::from(s.connected))]
        };
        Some(line.samples().flat_map(sample).collect())
    }
}
