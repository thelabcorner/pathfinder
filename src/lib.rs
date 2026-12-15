//! Candidate numerical profile inferred from Illustrator Pathfinder experiments.
pub mod algebraic;
pub mod boolean;
pub mod curves;
pub mod geometry;
mod outline;
pub mod svg;
use serde::{Deserialize, Serialize};
pub type Point = [f64; 2];
pub type Cubic = [Point; 4];
pub const Q: f64 = 1.0 / 16384.0;
pub const DEFAULT_PRECISION: f64 = 10.0;
pub const MAX_DEPTH: u32 = 16;
pub const MAX_COORD: f64 = 1e6;
pub const MAX_PAIR_TESTS: usize = 4_000_000;
pub type Result<T> = std::result::Result<T, &'static str>;

fn add(a: Point, b: Point) -> Point {
    [a[0] + b[0], a[1] + b[1]]
}
fn sub(a: Point, b: Point) -> Point {
    [a[0] - b[0], a[1] - b[1]]
}
fn mul(a: Point, s: f64) -> Point {
    [a[0] * s, a[1] * s]
}
fn mix(a: Point, b: Point, t: f64) -> Point {
    add(a, mul(sub(b, a), t))
}
fn cross(a: Point, b: Point) -> f64 {
    a[0] * b[1] - a[1] * b[0]
}
fn norm(a: Point) -> f64 {
    a[0].hypot(a[1])
}
fn valid(c: &Cubic) -> bool {
    c.iter()
        .flatten()
        .all(|x| x.is_finite() && x.abs() <= MAX_COORD)
}
fn line(c: &Cubic) -> bool {
    c[0] == c[1] && c[2] == c[3]
}
pub fn threshold(precision: f64) -> Result<f64> {
    if !precision.is_finite() || precision <= 0.0 || precision > 10000.0 {
        return Err("precision out of range");
    }
    Ok((4.0 / 3.0) * (precision * 72.0 / 25400.0 / Q).ceil() * Q)
}
pub fn depth(c: &Cubic, precision: f64) -> Result<u32> {
    if !valid(c) {
        return Err("invalid cubic");
    }
    let tau = threshold(precision)?;
    if line(c) {
        return Ok(0);
    }
    let mut m: f64 = 0.0;
    for i in 0..2 {
        for j in 0..2 {
            m = m.max((c[i][j] - 2.0 * c[i + 1][j] + c[i + 2][j]).abs());
        }
    }
    let mut n = 0;
    while m > tau {
        m *= 0.25;
        n += 1;
        if n > MAX_DEPTH {
            return Err("subdivision budget exceeded");
        }
    }
    Ok(n)
}
pub fn split(c: &Cubic, t: f64) -> (Cubic, Cubic) {
    let a = mix(c[0], c[1], t);
    let b = mix(c[1], c[2], t);
    let d = mix(c[2], c[3], t);
    let e = mix(a, b, t);
    let f = mix(b, d, t);
    let g = mix(e, f, t);
    ([c[0], a, e, g], [g, f, d, c[3]])
}
pub fn evaluate(c: &Cubic, t: f64) -> Point {
    split(c, t).0[3]
}
fn poly(c: &Cubic, n: u32) -> Vec<Point> {
    let count = 1usize << n;
    (0..=count)
        .map(|i| evaluate(c, i as f64 / count as f64))
        .collect()
}
fn line_t(s: f64) -> f64 {
    if s <= 0.0 {
        return 0.0;
    }
    if s >= 1.0 {
        return 1.0;
    }
    let (mut a, mut b) = (0.0, 1.0);
    for _ in 0..52 {
        let t = (a + b) * 0.5;
        if t * t * (3.0 - 2.0 * t) < s {
            a = t
        } else {
            b = t
        }
    }
    (a + b) * 0.5
}
fn parameter(c: &Cubic, i: usize, n: usize, s: f64) -> f64 {
    if line(c) {
        line_t(s)
    } else {
        (i as f64 + s) / n as f64
    }
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Contact {
    pub a: f64,
    pub b: f64,
    pub point: Point,
    pub residual: f64,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Contacts {
    pub depth_a: u32,
    pub depth_b: u32,
    pub contacts: Vec<Contact>,
    pub ambiguous: bool,
}
/// Chord intersections; collinear overlap and numerically ambiguous tangencies are flagged.
/// Parameters are interpolated along uniform dyadic chords; residual is on the original cubics.
pub fn intersections(a: &Cubic, b: &Cubic, precision: f64) -> Result<Contacts> {
    let da = depth(a, precision)?;
    let db = depth(b, precision)?;
    let na = 1usize << da;
    let nb = 1usize << db;
    if na.saturating_mul(nb) > MAX_PAIR_TESTS {
        return Err("pair budget exceeded");
    }
    let pa = poly(a, da);
    let pb = poly(b, db);
    let mut hits: Vec<Contact> = Vec::new();
    let mut ambiguous = false;
    for i in 0..na {
        let p = pa[i];
        let u = sub(pa[i + 1], p);
        let lu = norm(u);
        for j in 0..nb {
            let r = pb[j];
            let v = sub(pb[j + 1], r);
            let lv = norm(v);
            if (0..2).any(|k| {
                p[k].min(pa[i + 1][k]) > r[k].max(pb[j + 1][k])
                    || r[k].min(pb[j + 1][k]) > p[k].max(pa[i + 1][k])
            }) {
                continue;
            }
            if lu == 0.0 || lv == 0.0 {
                ambiguous = true;
                continue;
            }
            let w = sub(r, p);
            let det = cross(u, v);
            if det.abs() <= 1e-13 * lu * lv {
                if cross(u, w).abs() <= 1e-12 * lu * norm(w).max(1.0) {
                    ambiguous = true
                }
                continue;
            }
            let s = cross(w, v) / det;
            let t = cross(w, u) / det;
            if !(-1e-12..=1.0 + 1e-12).contains(&s) || !(-1e-12..=1.0 + 1e-12).contains(&t) {
                continue;
            }
            let aa = parameter(a, i, na, s.clamp(0.0, 1.0));
            let bb = parameter(b, j, nb, t.clamp(0.0, 1.0));
            if hits
                .iter()
                .any(|h| (h.a - aa).abs() < 1e-10 && (h.b - bb).abs() < 1e-10)
            {
                continue;
            }
            if hits.len() >= 4096 {
                return Err("contact budget exceeded");
            }
            let point = mix(p, pa[i + 1], s.clamp(0.0, 1.0));
            hits.push(Contact {
                a: aa,
                b: bb,
                point,
                residual: norm(sub(evaluate(a, aa), evaluate(b, bb))),
            });
        }
    }
    hits.sort_by(|a, b| a.a.total_cmp(&b.a).then(a.b.total_cmp(&b.b)));
    Ok(Contacts {
        depth_a: da,
        depth_b: db,
        contacts: hits,
        ambiguous,
    })
}
/// Subdivide an original cubic and translate its endpoint handles with the
/// specified contacts. The two endpoint tangent vectors are preserved.
pub fn reconstruct(c: &Cubic, a: f64, b: f64, start: Point, end: Point) -> Result<Cubic> {
    if !valid(c)
        || !a.is_finite()
        || !b.is_finite()
        || a < 0.0
        || b > 1.0
        || a >= b
        || !start
            .iter()
            .chain(end.iter())
            .all(|v| v.is_finite() && v.abs() <= MAX_COORD)
    {
        return Err("invalid reconstruction");
    }
    if line(c) {
        return Ok([start, start, end, end]);
    }
    let mut s = split(&split(c, b).0, a / b).1;
    s[1] = add(s[1], sub(start, s[0]));
    s[2] = add(s[2], sub(end, s[3]));
    s[0] = start;
    s[3] = end;
    if !valid(&s) {
        return Err("reconstruction out of bounds");
    }
    Ok(s)
}
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Request {
    pub a: Cubic,
    pub b: Cubic,
    #[serde(default = "default_precision")]
    pub precision: f64,
}
fn default_precision() -> f64 {
    DEFAULT_PRECISION
}
#[derive(Debug, Serialize)]
pub struct Analysis {
    pub threshold: f64,
    #[serde(flatten)]
    pub result: Contacts,
}
pub fn analyze(request: Request) -> Result<Analysis> {
    Ok(Analysis {
        threshold: threshold(request.precision)?,
        result: intersections(&request.a, &request.b, request.precision)?,
    })
}
pub fn analyze_json(input: &str) -> std::result::Result<String, String> {
    if input.len() > 65536 {
        return Err("input too large".into());
    }
    let request: Request = serde_json::from_str(input).map_err(|e| e.to_string())?;
    serde_json::to_string(&analyze(request).map_err(str::to_owned)?).map_err(|e| e.to_string())
}
#[cfg(target_arch = "wasm32")]
#[wasm_bindgen::prelude::wasm_bindgen]
pub fn analyze_wasm(input: &str) -> std::result::Result<String, wasm_bindgen::JsValue> {
    analyze_json(input).map_err(|e| wasm_bindgen::JsValue::from_str(&e))
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn transition() {
        assert_eq!(threshold(10.0).unwrap(), 0.037841796875);
    }
    #[test]
    fn arch() {
        let a = [[0., 0.], [0., 100.], [100., 100.], [100., 0.]];
        let b = [[25., -5.], [25., -5.], [25., 80.], [25., 80.]];
        let r = intersections(&a, &b, 10.).unwrap();
        assert_eq!(r.depth_a, 6);
        assert_eq!(r.contacts.len(), 1);
        let h = &r.contacts[0];
        assert!((h.point[0] - 25.).abs() < 1e-12);
        let s = reconstruct(&a, h.a, 1., h.point, a[3]).unwrap();
        let t = split(&a, h.a).1;
        assert!(norm(sub(sub(s[1], s[0]), sub(t[1], t[0]))) < 1e-12);
    }
    #[test]
    fn overlapping_lines() {
        let a = [[0., 0.], [0., 0.], [10., 0.], [10., 0.]];
        assert!(intersections(&a, &a, 10.).unwrap().ambiguous);
    }
    #[test]
    fn invalid() {
        assert!(threshold(0.).is_err());
        assert!(depth(&[[f64::NAN, 0.]; 4], 10.).is_err());
    }
}
