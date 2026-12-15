//! Experimental curve-native backend. One tagged sweep topology supplies
//! all extraction policies. Unlike the grid backend, no flattening is used.
//! The upstream sweep library is beta; this is not an exact algebraic solver.
use crate::boolean::{
    label, owner, Contour, Label, Mask, Operand, Operation, Rgb, Winding, MAX_JSON_BYTES,
    MAX_OPERANDS,
};
use crate::{line, valid, Cubic, Point, Result, MAX_COORD};
use kurbo::{BezPath, PathEl, PathSeg, Shape};
use linesweeper::topology::{ContourIdx, Topology, WindingNumber};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

pub const MAX_CURVE_SEGMENTS: usize = 256;
pub const MAX_SWEEP_EDGES: usize = 8192;
pub const MAX_CURVE_OUTPUT_SEGMENTS: usize = 16384;
pub const MAX_CURVE_LABELS: usize = 128;
pub const MAX_EXTRACTION_WORK: usize = 1_000_000;
#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CurveRequest {
    pub operation: Operation,
    pub operands: Vec<Operand>,
    /// Explicit sweep tolerance in points. Not the Adobe precision setting.
    pub epsilon: f64,
}
#[derive(Clone, Debug, Serialize)]
pub struct CurveRegion {
    /// Exterior first, followed by its immediate holes. CCW exterior.
    pub contours: Vec<Vec<Cubic>>,
    pub fill: Option<Rgb>,
    /// Signed cubic integrals, combined in floating-point document units.
    pub area: f64,
}
#[derive(Clone, Debug, Serialize)]
pub struct CurveEdge {
    pub segments: Vec<Cubic>,
    pub stroke: Rgb,
    pub width: u8,
}
#[derive(Clone, Debug, Serialize)]
pub struct CurveChain {
    pub segments: Vec<Cubic>,
    pub stroke: Rgb,
    pub width: u8,
    pub closed: bool,
}
fn outline_chains(edges: &[CurveEdge]) -> Vec<CurveChain> {
    let key = |p: Point| p.map(|x| if x == 0. { 0 } else { x.to_bits() });
    let links: Vec<_> = edges
        .iter()
        .map(|e| {
            (
                key(e.segments[0][0]),
                key(e.segments.last().unwrap()[3]),
                e.stroke,
            )
        })
        .collect();
    crate::outline::trace(&links)
        .into_iter()
        .map(|walk| {
            let stroke = edges[walk[0].0].stroke;
            let mut segments = Vec::new();
            for (i, f) in walk {
                let s = &edges[i].segments;
                if f {
                    segments.extend(s.iter().copied());
                } else {
                    segments.extend(s.iter().rev().map(|c| {
                        let mut c = *c;
                        c.reverse();
                        c
                    }));
                }
            }
            CurveChain {
                closed: segments[0][0] == segments.last().unwrap()[3],
                segments,
                stroke,
                width: 0,
            }
        })
        .collect()
}
#[derive(Clone, Debug, Serialize)]
pub struct CurveResult {
    pub operation: Operation,
    pub geometry: &'static str,
    pub epsilon: f64,
    pub regions: Vec<CurveRegion>,
    pub edges: Vec<CurveEdge>,
    pub outline_chains: Vec<CurveChain>,
    pub topology_edges: usize,
    pub extraction_labels: usize,
    pub outline_experimental: bool,
}
#[derive(Clone, Copy, Debug, Default, Eq, PartialEq)]
struct Windings([i32; MAX_OPERANDS]);
impl std::ops::Add for Windings {
    type Output = Self;
    fn add(mut self, rhs: Self) -> Self {
        self += rhs;
        self
    }
}
impl std::ops::AddAssign for Windings {
    fn add_assign(&mut self, rhs: Self) {
        for (a, b) in self.0.iter_mut().zip(rhs.0) {
            *a += b;
        }
    }
}
impl WindingNumber for Windings {
    type Tag = usize;
    fn single(tag: usize, positive: bool) -> Self {
        let mut w = Self::default();
        w.0[tag] = if positive { 1 } else { -1 };
        w
    }
    fn of_tag(&self, tag: usize) -> Self {
        let mut w = Self::default();
        w.0[tag] = self.0[tag];
        w
    }
}
fn mask(w: &Windings, operands: &[Operand]) -> Mask {
    operands
        .iter()
        .zip(w.0)
        .enumerate()
        .fold(0, |m, (i, (o, v))| {
            let inside = match o.winding {
                Winding::NonZero => v != 0,
                Winding::EvenOdd => v % 2 != 0,
            };
            if inside {
                m | 1 << i
            } else {
                m
            }
        })
}
fn point(p: kurbo::Point) -> Point {
    [
        if p.x == 0. { 0. } else { p.x },
        if p.y == 0. { 0. } else { p.y },
    ]
}
fn good(p: Point) -> bool {
    p.iter().all(|x| x.is_finite() && x.abs() <= MAX_COORD)
}
fn kp(p: Point) -> kurbo::Point {
    kurbo::Point::new(p[0], p[1])
}
fn charge(total: &mut usize, n: usize, limit: usize) -> Result<()> {
    *total = total
        .checked_add(n)
        .ok_or("curve segment budget exceeded")?;
    if *total > limit {
        return Err("curve segment budget exceeded");
    }
    Ok(())
}
fn to_path(o: &Operand, total: &mut usize) -> Result<BezPath> {
    if o.contours.is_empty() {
        return Err("operand must have contours");
    }
    let mut path = BezPath::new();
    for contour in &o.contours {
        match contour {
            Contour::Polygon { points } => {
                charge(total, points.len(), MAX_CURVE_SEGMENTS)?;
                if points.len() < 3 || points.iter().any(|&p| !good(p)) {
                    return Err("invalid polygon contour");
                }
                let mut prev = points[0];
                let mut count = 1;
                path.move_to(kp(prev));
                for &p in &points[1..] {
                    if p != prev {
                        path.line_to(kp(p));
                        prev = p;
                        count += 1;
                    }
                }
                if prev == points[0] {
                    count -= 1;
                }
                if count < 3 {
                    return Err("degenerate polygon contour");
                }
                path.close_path();
            }
            Contour::Cubic { segments } => {
                charge(total, segments.len(), MAX_CURVE_SEGMENTS)?;
                if segments.is_empty() {
                    return Err("empty cubic contour");
                }
                path.move_to(kp(segments[0][0]));
                let mut nondegenerate = 0;
                for (i, c) in segments.iter().enumerate() {
                    if !valid(c) {
                        return Err("invalid cubic");
                    }
                    if c[3] != segments[(i + 1) % segments.len()][0] {
                        return Err("cubic contour must be continuous and closed");
                    }
                    if c.iter().all(|&p| p == c[0]) {
                        continue;
                    }
                    nondegenerate += 1;
                    if line(c) {
                        path.line_to(kp(c[3]));
                    } else {
                        path.curve_to(kp(c[1]), kp(c[2]), kp(c[3]));
                    }
                }
                if nondegenerate == 0 {
                    return Err("degenerate cubic contour");
                }
                path.close_path();
            }
        }
    }
    Ok(path)
}
fn convert(path: &BezPath, closed: bool, total: &mut usize) -> Result<Vec<Cubic>> {
    if !matches!(path.elements().first(), Some(PathEl::MoveTo(_))) {
        return Err("invalid sweep path");
    }
    if path
        .elements()
        .iter()
        .skip(1)
        .any(|e| matches!(e, PathEl::MoveTo(_)))
    {
        return Err("unexpected multiple sweep subpaths");
    }
    if closed && !matches!(path.elements().last(), Some(PathEl::ClosePath)) {
        return Err("open sweep contour");
    }
    let mut out = Vec::new();
    for seg in path.segments() {
        let c = match seg {
            PathSeg::Line(l) => [point(l.p0), point(l.p0), point(l.p1), point(l.p1)],
            PathSeg::Quad(q) => {
                let c = q.raise();
                [point(c.p0), point(c.p1), point(c.p2), point(c.p3)]
            }
            PathSeg::Cubic(c) => [point(c.p0), point(c.p1), point(c.p2), point(c.p3)],
        };
        if !c
            .iter()
            .flatten()
            .all(|v| v.is_finite() && v.abs() <= MAX_COORD + 1.)
        {
            return Err("invalid sweep output coordinate");
        }
        if c.iter().all(|&p| p == c[0]) {
            continue;
        }
        if out.last().is_some_and(|p: &Cubic| p[3] != c[0]) {
            return Err("discontinuous sweep output");
        }
        charge(total, 1, MAX_CURVE_OUTPUT_SEGMENTS)?;
        out.push(c);
    }
    if out.is_empty() {
        return Err("empty sweep contour");
    }
    if closed && out[0][0] != out[out.len() - 1][3] {
        return Err("nonclosed sweep output");
    }
    Ok(out)
}
fn reverse(c: &mut [Cubic]) {
    c.reverse();
    for seg in c {
        seg.reverse();
    }
}
fn contour_output(path: &BezPath, outer: bool, total: &mut usize) -> Result<(Vec<Cubic>, f64)> {
    let mut c = convert(path, true, total)?;
    // Green's theorem is translation invariant for a closed contour.
    // Integrate around its first anchor to reduce large-origin cancellation.
    let origin = c[0][0];
    let local = kurbo::Affine::translate((-origin[0], -origin[1])) * path.clone();
    let a = local.area();
    if !a.is_finite() || a == 0. {
        return Err("zero or invalid sweep area");
    }
    if (a > 0.) != outer {
        reverse(&mut c);
    }
    Ok((c, if outer { a.abs() } else { -a.abs() }))
}
fn basic(op: Operation, m: Mask, n: usize) -> bool {
    match op {
        Operation::Union => m != 0,
        Operation::Intersection => m == (1 << n) - 1,
        Operation::Xor => m.count_ones() & 1 != 0,
        Operation::Difference => m == 1,
        Operation::MinusBack => m == 1 << (n - 1),
        _ => false,
    }
}
fn run(req: &CurveRequest) -> Result<CurveResult> {
    if req.operands.is_empty() || req.operands.len() > MAX_OPERANDS {
        return Err("expected 2 to 16 operands");
    }
    if !req.epsilon.is_finite() || !(1e-7..=0.1).contains(&req.epsilon) {
        return Err("epsilon out of range");
    }
    let mut total = 0;
    let paths: Vec<_> = req
        .operands
        .iter()
        .map(|o| to_path(o, &mut total))
        .collect::<Result<_>>()?;
    let topology = Topology::<Windings>::from_paths(
        paths.iter().enumerate().map(|(i, p)| (p, i)),
        req.epsilon,
    )
    .map_err(|_| "sweep rejected input")?;
    let topology_edges = topology.segment_indices().count();
    if topology_edges > MAX_SWEEP_EDGES {
        return Err("sweep edge budget exceeded");
    }
    let op = req.operation;
    let mut regions = Vec::new();
    let mut edges = Vec::new();
    let mut output_total = 0;
    let mut extraction_labels = 0;
    if op == Operation::Outline {
        let positions = topology.compute_positions();
        for idx in topology.segment_indices() {
            let left = mask(
                topology.winding_counter_clockwise(idx.first_half()),
                &req.operands,
            );
            let right = mask(topology.winding_clockwise(idx.first_half()), &req.operands);
            if left == right {
                continue;
            }
            let Some(i) = owner(left | right, &req.operands) else {
                continue;
            };
            let path = &positions[idx].path;
            let segments = convert(path, false, &mut output_total)?;
            edges.push(CurveEdge {
                segments,
                stroke: req.operands[i].fill.ok_or("missing outline paint")?,
                width: 0,
            });
        }
    } else {
        let basic_op = matches!(
            op,
            Operation::Union
                | Operation::Intersection
                | Operation::Xor
                | Operation::Difference
                | Operation::MinusBack
        );
        let mut groups = BTreeMap::<Label, Option<Rgb>>::new();
        if basic_op {
            let i = if op == Operation::Difference {
                0
            } else {
                req.operands.len() - 1
            };
            groups.insert(Label::Mask(0), req.operands[i].fill);
        } else {
            for idx in topology.segment_indices() {
                for w in [
                    topology.winding_clockwise(idx.first_half()),
                    topology.winding_counter_clockwise(idx.first_half()),
                ] {
                    if let Some((l, p)) = label(op, mask(w, &req.operands), &req.operands) {
                        groups.insert(l, Some(p));
                    }
                }
            }
        }
        extraction_labels = groups.len();
        if extraction_labels > MAX_CURVE_LABELS
            || extraction_labels.saturating_mul(topology_edges) > MAX_EXTRACTION_WORK
        {
            return Err("curve extraction budget exceeded");
        }
        for (key, fill) in groups {
            let contours = topology.contours(|w| {
                let m = mask(w, &req.operands);
                if basic_op {
                    basic(op, m, req.operands.len())
                } else {
                    label(op, m, &req.operands).is_some_and(|(l, _)| l == key)
                }
            });
            // A grandchild island is its own region, not a hole of the
            // root. Group only direct non-outer children with each outer.
            let mut holes = BTreeMap::<usize, Vec<usize>>::new();
            for (i, c) in contours.contours().enumerate() {
                if !c.outer {
                    let parent = c.parent.ok_or("unparented hole")?.0;
                    if !contours[ContourIdx(parent)].outer {
                        return Err("invalid contour nesting");
                    }
                    holes.entry(parent).or_default().push(i);
                }
            }
            for (i, c) in contours.contours().enumerate() {
                if !c.outer {
                    continue;
                }
                if regions.len() >= MAX_CURVE_LABELS * 4 {
                    return Err("curve region budget exceeded");
                }
                let (exterior, mut area) = contour_output(&c.path, true, &mut output_total)?;
                let mut rings = vec![exterior];
                for j in holes.remove(&i).unwrap_or_default() {
                    let (hole, a) =
                        contour_output(&contours[ContourIdx(j)].path, false, &mut output_total)?;
                    area += a;
                    rings.push(hole);
                }
                if !area.is_finite() || area <= 0. {
                    return Err("nonpositive curve region");
                }
                regions.push(CurveRegion {
                    contours: rings,
                    fill,
                    area,
                });
            }
            if !holes.is_empty() {
                return Err("unconsumed holes");
            }
        }
    }
    Ok(CurveResult {
        operation: op,
        geometry: "curve-preserving-experimental",
        epsilon: req.epsilon,
        regions,
        outline_chains: outline_chains(&edges),
        edges,
        topology_edges,
        extraction_labels,
        outline_experimental: op == Operation::Outline,
    })
}
pub fn execute(req: &CurveRequest) -> Result<CurveResult> {
    if req.operands.len() < 2 {
        return Err("expected 2 to 16 operands");
    }
    // Native unwind protection is a containment measure, not a proof of
    // correctness. WASM panic=abort can still trap: isolate in a worker.
    #[cfg(not(target_arch = "wasm32"))]
    {
        std::panic::catch_unwind(|| run(req)).map_err(|_| "curve sweep failed")?
    }
    #[cfg(target_arch = "wasm32")]
    {
        run(req)
    }
}
pub(crate) fn normalize_operand(operand: Operand, epsilon: f64) -> Result<Vec<CurveRegion>> {
    let req = CurveRequest {
        operation: Operation::Union,
        operands: vec![operand],
        epsilon,
    };
    #[cfg(not(target_arch = "wasm32"))]
    {
        Ok(std::panic::catch_unwind(|| run(&req))
            .map_err(|_| "curve sweep failed")??
            .regions)
    }
    #[cfg(target_arch = "wasm32")]
    {
        Ok(run(&req)?.regions)
    }
}
pub fn execute_json(input: &str) -> std::result::Result<String, String> {
    if input.len() > MAX_JSON_BYTES {
        return Err("input too large".into());
    }
    let request: CurveRequest = serde_json::from_str(input).map_err(|e| e.to_string())?;
    serde_json::to_string(&execute(&request).map_err(str::to_owned)?).map_err(|e| e.to_string())
}
#[cfg(target_arch = "wasm32")]
#[wasm_bindgen::prelude::wasm_bindgen]
pub fn curves_wasm(input: &str) -> std::result::Result<String, wasm_bindgen::JsValue> {
    execute_json(input).map_err(|e| wasm_bindgen::JsValue::from_str(&e))
}
