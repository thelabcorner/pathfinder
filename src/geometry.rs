//! Explicit preprocessing and exact-integer contact filtering. Neither
//! stroke expansion nor grid conversion is an implicit Boolean policy.
use crate::{
    boolean::{self, SliceRequest},
    line, valid, Cubic, Point, Result,
};
use kurbo::{BezPath, Cap, Join, PathEl, Stroke, StrokeOpts};
use serde::{Deserialize, Serialize};

const MAX_STROKE_SEGMENTS: usize = 256;
const MAX_STROKE_OUTPUT: usize = 16384;
const MAX_DASH_STEPS: f64 = 4096.;

#[derive(Clone, Copy, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum CapStyle {
    #[default]
    Butt,
    Round,
    Square,
}
#[derive(Clone, Copy, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum JoinStyle {
    #[default]
    Miter,
    Round,
    Bevel,
}
#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct StrokePath {
    pub segments: Vec<Cubic>,
    pub closed: bool,
}
#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct StrokeRequest {
    pub paths: Vec<StrokePath>,
    pub width: f64,
    pub tolerance: f64,
    #[serde(default)]
    pub cap: CapStyle,
    #[serde(default)]
    pub join: JoinStyle,
    #[serde(default = "default_miter")]
    pub miter_limit: f64,
    #[serde(default)]
    pub dash_pattern: Vec<f64>,
    #[serde(default)]
    pub dash_offset: f64,
    /// Regularize the raw nonzero winding outline with the curved sweep.
    #[serde(default)]
    pub normalize: bool,
}
fn default_miter() -> f64 {
    4.
}
#[derive(Clone, Debug, Serialize)]
pub struct StrokeResult {
    /// Nonzero-filled raw expansion; self-overlaps may remain.
    pub contours: Vec<Vec<Cubic>>,
    pub winding: &'static str,
    pub geometry: &'static str,
    pub tolerance: f64,
    pub normalized: bool,
}
fn kp(p: Point) -> kurbo::Point {
    kurbo::Point::new(p[0], p[1])
}
fn pt(p: kurbo::Point) -> Point {
    [
        if p.x == 0. { 0. } else { p.x },
        if p.y == 0. { 0. } else { p.y },
    ]
}
pub fn expand_stroke(r: &StrokeRequest) -> Result<StrokeResult> {
    if !r.width.is_finite() || !(1e-5..=1e4).contains(&r.width) {
        return Err("stroke width out of range");
    }
    if !r.tolerance.is_finite() || !(1e-5..=1.).contains(&r.tolerance) {
        return Err("stroke tolerance out of range");
    }
    if !r.miter_limit.is_finite() || !(1.0..=100.0).contains(&r.miter_limit) {
        return Err("miter limit out of range");
    }
    if r.dash_pattern.len() > 32
        || r.dash_pattern
            .iter()
            .any(|x| !x.is_finite() || *x < 1e-5 || *x > 1e6)
        || !r.dash_offset.is_finite()
        || r.dash_offset.abs() > 1e6
    {
        return Err("invalid dash pattern");
    }
    if r.paths.is_empty() || r.paths.len() > MAX_STROKE_SEGMENTS {
        return Err("invalid stroke path count");
    }
    let mut total = 0usize;
    let mut path = BezPath::new();
    let mut length_bound = 0.;
    for p in &r.paths {
        total = total
            .checked_add(p.segments.len())
            .ok_or("stroke segment budget exceeded")?;
        if p.segments.is_empty() || total > MAX_STROKE_SEGMENTS {
            return Err("stroke segment budget exceeded");
        }
        path.move_to(kp(p.segments[0][0]));
        for (i, c) in p.segments.iter().enumerate() {
            if !valid(c) {
                return Err("invalid stroke segment");
            }
            if i > 0 && p.segments[i - 1][3] != c[0] {
                return Err("discontinuous stroke path");
            }
            if c.iter().all(|v| *v == c[0]) {
                return Err("zero-length stroke segment unsupported");
            }
            for j in 0..3 {
                length_bound += (c[j + 1][0] - c[j][0]).hypot(c[j + 1][1] - c[j][1]);
            }
            if line(c) {
                path.line_to(kp(c[3]));
            } else {
                path.curve_to(kp(c[1]), kp(c[2]), kp(c[3]));
            }
        }
        if p.closed {
            if p.segments.last().ok_or("empty stroke path")?[3] != p.segments[0][0] {
                return Err("closed stroke requires explicit closing segment");
            }
            path.close_path();
        }
    }
    // Bound dash splitting before invoking dependency. Odd patterns
    // are duplicated, as in SVG. All-zero patterns are refused.
    let mut dashes = r.dash_pattern.clone();
    if dashes.len() % 2 == 1 {
        dashes.extend(r.dash_pattern.iter().copied());
    }
    if !dashes.is_empty() {
        let period: f64 = dashes.iter().sum();
        if (length_bound / period + r.paths.len() as f64 + 1.) * dashes.len() as f64
            > MAX_DASH_STEPS
        {
            return Err("dash expansion budget exceeded");
        }
    }
    let cap = match r.cap {
        CapStyle::Butt => Cap::Butt,
        CapStyle::Square => Cap::Square,
        CapStyle::Round => Cap::Round,
    };
    let join = match r.join {
        JoinStyle::Miter => Join::Miter,
        JoinStyle::Bevel => Join::Bevel,
        JoinStyle::Round => Join::Round,
    };
    let mut style = Stroke::new(r.width)
        .with_caps(cap)
        .with_join(join)
        .with_miter_limit(r.miter_limit);
    if !dashes.is_empty() {
        style = style.with_dashes(r.dash_offset.rem_euclid(dashes.iter().sum()), dashes);
    }
    let expanded = kurbo::stroke(path.iter(), &style, &StrokeOpts::default(), r.tolerance);
    if expanded.elements().len() > MAX_STROKE_OUTPUT * 2 {
        return Err("stroke output budget exceeded");
    }
    let mut contours = Vec::new();
    let mut current = Vec::new();
    let mut cursor = None;
    let mut start = None;
    let mut count = 0;
    // Kurbo round caps may return an implicit fill closure rather than
    // ClosePath. Materialize exactly the closure that nonzero filling uses.
    let finish = |current: &mut Vec<Cubic>,
                  contours: &mut Vec<Vec<Cubic>>,
                  count: &mut usize|
     -> Result<()> {
        if !current.is_empty() {
            let a = current.last().unwrap()[3];
            let z = current[0][0];
            if a != z {
                let c = [a, a, z, z];
                if !valid(&c) {
                    return Err("stroke output coordinate out of range");
                }
                current.push(c);
                *count += 1;
            }
            if *count > MAX_STROKE_OUTPUT {
                return Err("stroke output budget exceeded");
            }
            contours.push(std::mem::take(current));
        }
        Ok(())
    };
    for e in expanded.elements() {
        let c = match *e {
            PathEl::MoveTo(p) => {
                finish(&mut current, &mut contours, &mut count)?;
                cursor = Some(pt(p));
                start = cursor;
                continue;
            }
            PathEl::LineTo(p) => {
                let a = cursor.ok_or("missing stroke move")?;
                [a, a, pt(p), pt(p)]
            }
            PathEl::QuadTo(p, q) => {
                let a = cursor.ok_or("missing stroke move")?;
                let p = pt(p);
                let q = pt(q);
                [
                    a,
                    [
                        a[0] + (p[0] - a[0]) * 2. / 3.,
                        a[1] + (p[1] - a[1]) * 2. / 3.,
                    ],
                    [
                        q[0] + (p[0] - q[0]) * 2. / 3.,
                        q[1] + (p[1] - q[1]) * 2. / 3.,
                    ],
                    q,
                ]
            }
            PathEl::CurveTo(p, q, z) => [cursor.ok_or("missing stroke move")?, pt(p), pt(q), pt(z)],
            PathEl::ClosePath => {
                cursor.ok_or("missing stroke move")?;
                start.ok_or("missing stroke move")?;
                finish(&mut current, &mut contours, &mut count)?;
                cursor = None;
                start = None;
                continue;
            }
        };
        if !valid(&c) {
            return Err("stroke output coordinate out of range");
        }
        cursor = Some(c[3]);
        if !c.iter().all(|v| *v == c[0]) {
            current.push(c);
            count += 1;
        }
        if count > MAX_STROKE_OUTPUT {
            return Err("stroke output budget exceeded");
        }
    }
    finish(&mut current, &mut contours, &mut count)?;
    if r.normalize && !contours.is_empty() {
        let operand = boolean::Operand {
            contours: contours
                .into_iter()
                .map(|segments| boolean::Contour::Cubic { segments })
                .collect(),
            winding: boolean::Winding::NonZero,
            fill: Some([0, 0, 0]),
        };
        contours = crate::curves::normalize_operand(operand, r.tolerance.min(0.1))?
            .into_iter()
            .flat_map(|r| r.contours)
            .collect();
    }
    Ok(StrokeResult {
        contours,
        winding: "nonZero",
        geometry: "stroke-expanded",
        tolerance: r.tolerance,
        normalized: r.normalize,
    })
}

/// Exact dyadic Bernstein control-hull exclusion for *integer* input.
/// Returned boxes are a conservative cover, not certified roots.
/// Equal-denominator controls are scaled by 8 at each split. At depth
/// 24, |coordinate| <= 1e6 * 2^72, comfortably inside signed i128.
pub type IntegerCubic = [[i64; 2]; 4];
pub(crate) type WideCubic = [[i128; 2]; 4];
#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct IsolationRequest {
    pub a: IntegerCubic,
    pub b: IntegerCubic,
    pub depth: u8,
}
#[derive(Clone, Debug, Serialize)]
pub struct ParameterBox {
    pub a_index: u32,
    pub b_index: u32,
    pub depth: u8,
}
#[derive(Clone, Debug, Serialize)]
pub struct IsolationResult {
    pub classification: &'static str,
    pub exact_hull_arithmetic: bool,
    pub boxes: Vec<ParameterBox>,
    pub visited: usize,
}
pub(crate) fn halves(c: WideCubic) -> [WideCubic; 2] {
    let mut l = [[0; 2]; 4];
    let mut r = l;
    for j in 0..2 {
        let [a, b, c, d] = [c[0][j], c[1][j], c[2][j], c[3][j]];
        let m = a + 3 * b + 3 * c + d;
        for (i, v) in [8 * a, 4 * (a + b), 2 * (a + 2 * b + c), m]
            .into_iter()
            .enumerate()
        {
            l[i][j] = v;
        }
        for (i, v) in [m, 2 * (b + 2 * c + d), 4 * (c + d), 8 * d]
            .into_iter()
            .enumerate()
        {
            r[i][j] = v;
        }
    }
    [l, r]
}
pub(crate) fn disjoint(a: &WideCubic, b: &WideCubic) -> bool {
    (0..2).any(|j| {
        let (mut amin, mut amax, mut bmin, mut bmax) = (a[0][j], a[0][j], b[0][j], b[0][j]);
        for i in 1..4 {
            amin = amin.min(a[i][j]);
            amax = amax.max(a[i][j]);
            bmin = bmin.min(b[i][j]);
            bmax = bmax.max(b[i][j]);
        }
        amax < bmin || bmax < amin
    })
}
pub fn isolate(r: &IsolationRequest) -> Result<IsolationResult> {
    if !(1..=24).contains(&r.depth)
        || r.a
            .iter()
            .chain(r.b.iter())
            .flatten()
            .any(|x| x.unsigned_abs() > 1_000_000)
    {
        return Err("integer isolation domain exceeded");
    }
    let mut rev = r.b;
    rev.reverse();
    if r.a == r.b || r.a == rev {
        return Ok(IsolationResult {
            classification: "identical-parameterization",
            exact_hull_arithmetic: true,
            boxes: Vec::new(),
            visited: 0,
        });
    }
    let widen = |c: IntegerCubic| c.map(|p| p.map(i128::from));
    let mut stack = vec![(widen(r.a), widen(r.b), 0u32, 0u32, 0u8)];
    let mut boxes = Vec::new();
    let mut visited = 0;
    while let Some((a, b, i, j, d)) = stack.pop() {
        visited += 1;
        if visited > 200_000 {
            return Err("isolation work budget exceeded; no partial certificate");
        }
        if disjoint(&a, &b) {
            continue;
        }
        if d == r.depth {
            if boxes.len() >= 8192 {
                return Err("isolation candidate budget exceeded; possible overlap");
            }
            boxes.push(ParameterBox {
                a_index: i,
                b_index: j,
                depth: d,
            });
            continue;
        }
        let aa = halves(a);
        let bb = halves(b);
        for x in (0..2).rev() {
            for y in (0..2).rev() {
                stack.push((aa[x], bb[y], i * 2 + x as u32, j * 2 + y as u32, d + 1));
            }
        }
    }
    Ok(IsolationResult {
        classification: if boxes.is_empty() {
            "certified-disjoint"
        } else {
            "candidate-cover"
        },
        exact_hull_arithmetic: true,
        boxes,
        visited,
    })
}

/// Geometry actions share one JSON entry point, with tagged strict schemas.
#[derive(Deserialize)]
#[serde(
    tag = "action",
    content = "request",
    rename_all = "camelCase",
    deny_unknown_fields
)]
pub enum GeometryRequest {
    Slice(SliceRequest),
    ExpandStroke(StrokeRequest),
    Isolate(IsolationRequest),
    AlgebraicProject(IsolationRequest),
}
pub fn execute_json(input: &str) -> std::result::Result<String, String> {
    if input.len() > boolean::MAX_JSON_BYTES {
        return Err("input too large".into());
    }
    let req: GeometryRequest = serde_json::from_str(input).map_err(|e| e.to_string())?;
    let run = || -> std::result::Result<String, String> {
        match req {
            GeometryRequest::Slice(r) => {
                serde_json::to_string(&boolean::slice(&r).map_err(str::to_owned)?)
            }
            GeometryRequest::ExpandStroke(r) => {
                serde_json::to_string(&expand_stroke(&r).map_err(str::to_owned)?)
            }
            GeometryRequest::Isolate(r) => {
                serde_json::to_string(&isolate(&r).map_err(str::to_owned)?)
            }
            GeometryRequest::AlgebraicProject(r) => {
                serde_json::to_string(&crate::algebraic::project(&r).map_err(str::to_owned)?)
            }
        }
        .map_err(|e| e.to_string())
    };
    #[cfg(not(target_arch = "wasm32"))]
    {
        std::panic::catch_unwind(run).map_err(|_| "geometry dependency failed".to_owned())?
    }
    #[cfg(target_arch = "wasm32")]
    {
        run()
    }
}
#[cfg(target_arch = "wasm32")]
#[wasm_bindgen::prelude::wasm_bindgen]
pub fn geometry_wasm(input: &str) -> std::result::Result<String, wasm_bindgen::JsValue> {
    execute_json(input).map_err(|e| wasm_bindgen::JsValue::from_str(&e))
}
