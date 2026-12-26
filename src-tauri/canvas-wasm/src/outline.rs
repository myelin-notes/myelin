use myelin_core::stroke::{Geometry, Sample};

type V = [f32; 2];

/// Closed polygons to fill together with the nonzero rule, `starts` holding each one's first point.
#[derive(Default)]
pub struct Outline {
    pub points: Vec<f32>,
    pub starts: Vec<u32>,
}

#[derive(Clone, Copy)]
struct Knot {
    at: V,
    tangent: V,
    r: f32,
}

impl Knot {
    fn side(&self, sign: f32) -> V {
        let [x, y] = self.tangent;
        [
            self.at[0] - y * self.r * sign,
            self.at[1] + x * self.r * sign,
        ]
    }
}

impl Outline {
    /// `tolerance` is how far, in world units, the polygons may stray from the true edge.
    pub fn new(line: &Geometry, tolerance: f32) -> Self {
        let mut out = Self::default();
        let samples: Vec<_> = line.samples().collect();
        for run in samples.chunk_by(|_, next| next.connected) {
            out.run(run, tolerance);
        }
        out
    }

    // Every polygon turns the same way, so overlaps add up under the nonzero rule and never cancel into
    // a hole. A step whose inner edge runs backwards would turn the other way, so it is a capsule of its own.
    fn run(&mut self, run: &[Sample], tolerance: f32) {
        let knots = knots(run, tolerance);
        let last = knots.len() - 1;
        let mut start = 0;
        for i in 0..last {
            let (a, b) = (&knots[i], &knots[i + 1]);
            let folds = [1.0, -1.0]
                .iter()
                .any(|&s| dot(sub(b.side(s), a.side(s)), sub(b.at, a.at)) < 0.0);
            // A line that turns straight back swaps its sides.
            if folds || dot(a.tangent, b.tangent) <= 0.0 {
                self.strip(&knots[start..=i], start == 0, false, tolerance);
                self.strip(
                    &[*a, *b].map(|k| Knot {
                        tangent: unit(sub(b.at, a.at), k.tangent),
                        ..k
                    }),
                    true,
                    true,
                    tolerance,
                );
                start = i + 1;
            }
        }
        self.strip(&knots[start..], start == 0, true, tolerance);
    }

    fn strip(&mut self, knots: &[Knot], head: bool, tail: bool, tolerance: f32) {
        let (Some(first), Some(last)) = (knots.first(), knots.last()) else {
            return;
        };
        if knots.len() == 1 && !(head || tail) {
            return;
        }
        self.starts.push(self.points.len() as u32 / 2);
        for k in knots {
            self.points.extend(k.side(-1.0));
        }
        if tail {
            self.cap(last, -1.0, tolerance);
        }
        for k in knots.iter().rev() {
            self.points.extend(k.side(1.0));
        }
        if head {
            self.cap(first, 1.0, tolerance);
        }
    }

    /// The half circle from one side of `k` to the other, without its end points.
    fn cap(&mut self, k: &Knot, from: f32, tolerance: f32) {
        let steps = (std::f32::consts::PI / arc_step(k.r, tolerance)).ceil() as u32;
        let [tx, ty] = k.tangent.map(|v| -v * from);
        let [nx, ny] = [-k.tangent[1] * from, k.tangent[0] * from];
        for i in 1..steps {
            let (sin, cos) = (std::f32::consts::PI * i as f32 / steps as f32).sin_cos();
            self.points.extend([
                k.at[0] + (nx * cos + tx * sin) * k.r,
                k.at[1] + (ny * cos + ty * sin) * k.r,
            ]);
        }
    }
}

/// The largest turn whose chord stays within `tolerance` of a circle of radius `r`.
fn arc_step(r: f32, tolerance: f32) -> f32 {
    2.0 * (1.0 - tolerance / r.max(tolerance)).acos().clamp(0.05, 0.8)
}

/// The curve the native renderer draws through the samples (`ink.wgsl`), cut into straight steps.
fn knots(run: &[Sample], tolerance: f32) -> Vec<Knot> {
    let at = |i: usize| [run[i].point[0], run[i].point[1]];
    let radius = |i: usize| run[i].point[2];
    let mut knots = Vec::with_capacity(run.len() * 2);
    for i in 0..run.len().saturating_sub(1) {
        let (p1, p2) = (at(i), at(i + 1));
        let (r1, r2) = (radius(i), radius(i + 1));
        let (p0, r0) = match i {
            0 => (sub(add(p1, p1), p2), r1),
            _ => (at(i - 1), radius(i - 1)),
        };
        let (p3, r3) = if i + 2 < run.len() {
            (at(i + 2), radius(i + 2))
        } else {
            (sub(add(p2, p2), p1), r2)
        };
        let chord = unit(sub(p2, p1), [1.0, 0.0]);
        let (u1, u2) = (tangent(p0, p1, p2), tangent(p1, p2, p3));
        let scale = length(sub(p2, p1)).sqrt();
        let (m1, m2) = (u1.map(|v| v * scale), u2.map(|v| v * scale));
        let (t1, t2) = (unit(u1, chord), unit(u2, chord));

        let b1 = add(p1, m1.map(|v| v / 3.0));
        let b2 = sub(p2, m2.map(|v| v / 3.0));
        let bend = |a: V, b: V, c: V| length(add(sub(a, add(b, b)), c));
        let flatness = bend(p1, b1, b2).max(bend(b1, b2, p2));
        let turn = dot(t1, t2).clamp(-1.0, 1.0).acos();
        let steps = (0.75 * flatness / tolerance)
            .sqrt()
            .max(turn / arc_step(r1.max(r2), tolerance))
            .ceil()
            .clamp(1.0, 64.0) as u32;

        if i == 0 {
            knots.push(Knot {
                at: p1,
                tangent: t1,
                r: r1,
            });
        }
        for step in 1..steps {
            let t = step as f32 / steps as f32;
            let axis = |j: usize| hermite(p1[j], m1[j], p2[j], m2[j], t);
            let slope = |j: usize| hermite_slope(p1[j], m1[j], p2[j], m2[j], t);
            let r = hermite(r1, (r2 - r0) / 2.0, r2, (r3 - r1) / 2.0, t);
            knots.push(Knot {
                at: [axis(0), axis(1)],
                tangent: unit([slope(0), slope(1)], chord),
                r: r.max(0.0),
            });
        }
        knots.push(Knot {
            at: p2,
            tangent: t2,
            r: r2,
        });
    }
    if knots.is_empty() {
        knots.push(Knot {
            at: at(0),
            tangent: [1.0, 0.0],
            r: radius(0),
        });
    }
    knots
}

/// Centripetal Catmull-Rom.
fn tangent(a: V, b: V, c: V) -> V {
    let before = length(sub(b, a)).sqrt().max(1e-3);
    let after = length(sub(c, b)).sqrt().max(1e-3);
    std::array::from_fn(|i| {
        (b[i] - a[i]) / before - (c[i] - a[i]) / (before + after) + (c[i] - b[i]) / after
    })
}

fn hermite(p1: f32, m1: f32, p2: f32, m2: f32, t: f32) -> f32 {
    let (t2, t3) = (t * t, t * t * t);
    (2.0 * t3 - 3.0 * t2 + 1.0) * p1
        + (t3 - 2.0 * t2 + t) * m1
        + (3.0 * t2 - 2.0 * t3) * p2
        + (t3 - t2) * m2
}

fn hermite_slope(p1: f32, m1: f32, p2: f32, m2: f32, t: f32) -> f32 {
    let t2 = t * t;
    (6.0 * t2 - 6.0 * t) * (p1 - p2) + (3.0 * t2 - 4.0 * t + 1.0) * m1 + (3.0 * t2 - 2.0 * t) * m2
}

fn add(a: V, b: V) -> V {
    [a[0] + b[0], a[1] + b[1]]
}

fn sub(a: V, b: V) -> V {
    [a[0] - b[0], a[1] - b[1]]
}

fn dot(a: V, b: V) -> f32 {
    a[0] * b[0] + a[1] * b[1]
}

fn length(v: V) -> f32 {
    v[0].hypot(v[1])
}

fn unit(v: V, fallback: V) -> V {
    let l = length(v);
    if l > 1e-6 {
        [v[0] / l, v[1] / l]
    } else {
        fallback
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use myelin_core::pen::{Pen, StrokeBuilder};

    fn covered(outline: &Outline, p: V) -> bool {
        let mut winding = 0;
        let ends = outline.starts.iter().skip(1).copied();
        let ends = ends.chain([outline.points.len() as u32 / 2]);
        for (&start, end) in outline.starts.iter().zip(ends) {
            let polygon = &outline.points[start as usize * 2..end as usize * 2];
            let n = polygon.len() / 2;
            for i in 0..n {
                let j = (i + 1) % n;
                let (a, b) = (&polygon[i * 2..][..2], &polygon[j * 2..][..2]);
                let side = (b[0] - a[0]) * (p[1] - a[1]) - (p[0] - a[0]) * (b[1] - a[1]);
                if a[1] <= p[1] && b[1] > p[1] && side > 0.0 {
                    winding += 1;
                } else if a[1] > p[1] && b[1] <= p[1] && side < 0.0 {
                    winding -= 1;
                }
            }
        }
        winding != 0
    }

    /// Fills exactly what core says the stroke covers, up to `slack` at the edge.
    fn check(width: f32, dashed: bool, path: impl Fn(f32) -> V) {
        let slack = 0.6;
        let pen = Pen {
            width,
            pressure: true,
            streamline_px: 0.0,
            dashed,
            color: 0,
        };
        let mut builder = StrokeBuilder::new(pen, 0.5);
        for i in 0..=400 {
            let t = i as f32 / 400.0;
            builder.point(path(t), 0.5 + 0.4 * (t * 3.0).sin(), 1.0, false);
        }
        let (line, _) = builder.finish_geometry().unwrap();
        let outline = Outline::new(&line, 0.05);
        let [x0, y0, x1, y1] = line.bounds();
        let (mut inside, mut outside) = (0, 0);
        for i in 0..60 {
            for j in 0..60 {
                let p = [
                    x0 - 2.0 + (x1 - x0 + 4.0) * i as f32 / 59.0,
                    y0 - 2.0 + (y1 - y0 + 4.0) * j as f32 / 59.0,
                ];
                if line.hits(p, -slack) {
                    inside += 1;
                    assert!(covered(&outline, p), "hole at {p:?}, width {width}");
                } else if !line.hits(p, slack) {
                    outside += 1;
                    assert!(!covered(&outline, p), "spill at {p:?}, width {width}");
                }
            }
        }
        assert!(inside > 50 && outside > 50, "{inside} {outside}");
    }

    #[test]
    fn fills_what_the_stroke_covers() {
        for width in [4.0, 12.0, 30.0] {
            for dashed in [false, true] {
                // Loops, tight hairpins and a line that doubles back on itself.
                check(width, dashed, |t| {
                    [t * 200.0 + 40.0 * (t * 25.0).sin(), 50.0 * (t * 25.0).cos()]
                });
                check(width, dashed, |t| [100.0 * (t * 30.0).sin(), t * 60.0]);
                check(width, dashed, |t| [150.0 * (0.5 - (t - 0.5).abs()), 0.0]);
            }
        }
    }

    #[test]
    fn a_tap_is_a_disc() {
        let mut builder = StrokeBuilder::new(
            Pen {
                width: 10.0,
                ..Pen::default()
            },
            1.0,
        );
        builder.point([5.0, 5.0], 1.0, 1.0, false);
        let (line, _) = builder.finish_geometry().unwrap();
        let r = line.samples().next().unwrap().point[2];
        let outline = Outline::new(&line, 0.05);
        for i in 0..12 {
            let (sin, cos) = (i as f32 * 0.52).sin_cos();
            assert!(covered(
                &outline,
                [5.0 + cos * (r - 0.2), 5.0 + sin * (r - 0.2)]
            ));
            assert!(!covered(
                &outline,
                [5.0 + cos * (r + 0.2), 5.0 + sin * (r + 0.2)]
            ));
        }
    }
}
