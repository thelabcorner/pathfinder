//! Bounded grid polygon topology. Independent from the experimental Adobe
//! contact kernel. Cubic inputs require explicit opt-in to linearization.
use crate::{line, split, valid, Cubic, Point, Result, MAX_COORD, MAX_DEPTH};
use i_overlay::core::{fill_rule::FillRule, overlay::Overlay, overlay_rule::OverlayRule};
use i_overlay::i_float::int::point::IntPoint;
use i_overlay::i_shape::int::shape::IntShapes;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

pub const MAX_OPERANDS: usize = 16;
pub const MAX_INPUT_POINTS: usize = 8192;
pub const MAX_FLAT_POINTS: usize = 8192;
pub const MAX_OUTPUT_POINTS: usize = 32768;
pub const MAX_REGIONS: usize = 512;
pub const MAX_OVERLAY_WORK: u64 = 100_000_000;
pub const MAX_INTERSECTION_CANDIDATES: usize = 250_000;
pub const MAX_JSON_BYTES: usize = 2 * 1024 * 1024;
// Well inside iOverlay's documented i64 range and JSON safe integers.
const MAX_GRID_COORD: f64 = (1u64 << 40) as f64;
type Grid = IntPoint<i64>;
type Shapes = IntShapes<i64>;
pub(crate) type Rgb = [u8; 3];
pub(crate) type Mask = u32;

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Operation {
    Union,
    Difference,
    Intersection,
    Xor,
    MinusBack,
    Divide,
    Trim,
    Merge,
    Crop,
    Outline,
}
#[derive(Clone, Copy, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Winding {
    #[default]
    NonZero,
    EvenOdd,
}
impl From<Winding> for FillRule {
    fn from(w: Winding) -> Self {
        match w {
            Winding::NonZero => FillRule::NonZero,
            Winding::EvenOdd => FillRule::EvenOdd,
        }
    }
}
#[derive(Clone, Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub enum Contour {
    Polygon { points: Vec<Point> },
    Cubic { segments: Vec<Cubic> },
}
#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Operand {
    pub contours: Vec<Contour>,
    #[serde(default)]
    pub winding: Winding,
    pub fill: Option<Rgb>,
}
#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct BooleanRequest {
    pub operation: Operation,
    pub operands: Vec<Operand>,
    #[serde(default = "default_grid")]
    pub grid_size: f64,
    /// Infinity-norm input approximation tolerance; not a topology guarantee.
    pub curve_tolerance: Option<f64>,
}
fn default_grid() -> f64 {
    1e-6
}

#[derive(Clone, Debug, Serialize)]
pub struct Region {
    /// First ring is exterior (CCW), subsequent rings are holes (CW).
    /// Integer vertices in grid units; multiply by result.grid_size for points.
    pub contours: Vec<Vec<[i64; 2]>>,
    pub fill: Option<Rgb>,
    /// Exact twice-area in squared grid units, decimal string for JS safety.
    pub area2_grid: String,
}
#[derive(Clone, Debug, Serialize)]
pub struct OutlineEdge {
    pub start: [i64; 2],
    pub end: [i64; 2],
    pub stroke: Rgb,
    pub width: u8,
}
#[derive(Clone, Debug, Serialize)]
pub struct OutlineChain {
    pub points: Vec<[i64; 2]>,
    pub stroke: Rgb,
    pub width: u8,
    pub closed: bool,
}
fn outline_chains(edges: &[OutlineEdge]) -> Vec<OutlineChain> {
    let links: Vec<_> = edges.iter().map(|e| (e.start, e.end, e.stroke)).collect();
    crate::outline::trace(&links)
        .into_iter()
        .map(|walk| {
            let (i, f) = walk[0];
            let e = &edges[i];
            let mut points = vec![if f { e.start } else { e.end }];
            for (i, f) in walk {
                points.push(if f { edges[i].end } else { edges[i].start });
            }
            OutlineChain {
                closed: points.first() == points.last(),
                points,
                stroke: e.stroke,
                width: 0,
            }
        })
        .collect()
}
#[derive(Clone, Debug, Serialize)]
pub struct BooleanResult {
    pub operation: Operation,
    pub grid_size: f64,
    pub geometry: &'static str,
    pub curve_tolerance: Option<f64>,
    pub collapsed_vertices: usize,
    pub regions: Vec<Region>,
    pub edges: Vec<OutlineEdge>,
    pub outline_chains: Vec<OutlineChain>,
    pub outline_experimental: bool,
    pub overlay_calls: u32,
}

#[derive(Default)]
struct Budget {
    input: usize,
    flat: usize,
    collapsed: usize,
    work: u64,
    calls: u32,
    linearized: bool,
}
fn charge(slot: &mut usize, amount: usize, limit: usize, msg: &'static str) -> Result<()> {
    *slot = slot.checked_add(amount).ok_or(msg)?;
    if *slot > limit {
        return Err(msg);
    }
    Ok(())
}
fn grid_point(p: Point, grid: f64) -> Result<Grid> {
    if p.iter().any(|x| !x.is_finite() || x.abs() > MAX_COORD) {
        return Err("coordinate out of range");
    }
    let x = (p[0] / grid).round();
    let y = (p[1] / grid).round();
    if x.abs() > MAX_GRID_COORD || y.abs() > MAX_GRID_COORD {
        return Err("grid coordinate budget exceeded");
    }
    Ok(Grid::new(x as i64, y as i64))
}
fn append_point(out: &mut Vec<Grid>, p: Point, grid: f64, budget: &mut Budget) -> Result<()> {
    charge(
        &mut budget.flat,
        1,
        MAX_FLAT_POINTS,
        "linearized point budget exceeded",
    )?;
    let q = grid_point(p, grid)?;
    if out.last() == Some(&q) {
        budget.collapsed += 1;
    } else {
        out.push(q);
    }
    Ok(())
}
fn flatten(c: &Cubic, n: u32, grid: f64, out: &mut Vec<Grid>, b: &mut Budget) -> Result<()> {
    if n == 0 {
        return append_point(out, c[0], grid, b);
    }
    let (left, right) = split(c, 0.5);
    flatten(&left, n - 1, grid, out, b)?;
    flatten(&right, n - 1, grid, out, b)
}
fn flat_depth(c: &Cubic, tolerance: f64) -> Result<u32> {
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
    while 0.75 * m > tolerance {
        m *= 0.25;
        n += 1;
        if n > MAX_DEPTH {
            return Err("linearization depth exceeded");
        }
    }
    Ok(n)
}
fn prepare(o: &Operand, grid: f64, tolerance: Option<f64>, b: &mut Budget) -> Result<Shapes> {
    if o.contours.is_empty() {
        return Err("operand must have contours");
    }
    let mut paths = Vec::with_capacity(o.contours.len().min(MAX_INPUT_POINTS));
    for c in &o.contours {
        let mut out = Vec::new();
        match c {
            Contour::Polygon { points } => {
                charge(
                    &mut b.input,
                    points.len(),
                    MAX_INPUT_POINTS,
                    "input point budget exceeded",
                )?;
                for &p in points {
                    append_point(&mut out, p, grid, b)?;
                }
            }
            Contour::Cubic { segments } => {
                let tol = tolerance.ok_or("cubic input requires explicit curve_tolerance")?;
                b.linearized = true;
                charge(
                    &mut b.input,
                    segments
                        .len()
                        .checked_mul(4)
                        .ok_or("input point budget exceeded")?,
                    MAX_INPUT_POINTS,
                    "input point budget exceeded",
                )?;
                if segments.is_empty() {
                    return Err("empty cubic contour");
                }
                for (i, c) in segments.iter().enumerate() {
                    if !valid(c) {
                        return Err("invalid cubic");
                    }
                    if c[3] != segments[(i + 1) % segments.len()][0] {
                        return Err("cubic contour must be continuous and closed");
                    }
                    let n = flat_depth(c, tol)?;
                    if b.flat.saturating_add(1usize << n) > MAX_FLAT_POINTS {
                        return Err("linearized point budget exceeded");
                    }
                    flatten(c, n, grid, &mut out, b)?;
                }
            }
        }
        if out.len() > 1 && out.first() == out.last() {
            out.pop();
        }
        if out.len() < 3
            || out
                .iter()
                .map(|p| (p.x, p.y))
                .collect::<BTreeSet<_>>()
                .len()
                < 3
        {
            return Err("contour collapses on selected grid");
        }
        paths.push(out);
    }
    let count: usize = paths.iter().map(Vec::len).sum();
    account(b, count)?;
    check_candidates(paths.iter().map(Vec::as_slice))?;
    let mut overlay = Overlay::<i64>::from_subj(&paths);
    let shapes = overlay.overlay(OverlayRule::Subject, o.winding.into());
    validate_output(&shapes)?;
    Ok(shapes)
}
fn size(s: &Shapes) -> usize {
    s.iter().flatten().map(Vec::len).sum()
}
fn account(b: &mut Budget, n: usize) -> Result<()> {
    if n > MAX_OUTPUT_POINTS {
        return Err("overlay input budget exceeded");
    }
    b.work = b
        .work
        .checked_add((n as u64).saturating_mul(n as u64))
        .ok_or("overlay work budget exceeded")?;
    if b.work > MAX_OVERLAY_WORK {
        return Err("overlay work budget exceeded");
    }
    b.calls += 1;
    Ok(())
}
// Inclusive bounding-box sweep caps dense intersection candidates.
fn check_candidates<'a>(rings: impl Iterator<Item = &'a [Grid]>) -> Result<()> {
    let mut boxes = Vec::new();
    for r in rings {
        for (a, b) in r.iter().zip(r.iter().cycle().skip(1)) {
            boxes.push((a.x.min(b.x), a.x.max(b.x), a.y.min(b.y), a.y.max(b.y)));
        }
    }
    boxes.sort_unstable_by_key(|x| (x.0, x.2, x.1, x.3));
    let mut candidates = 0;
    for (i, a) in boxes.iter().enumerate() {
        for b in &boxes[i + 1..] {
            if b.0 > a.1 {
                break;
            }
            if b.2 <= a.3 && a.2 <= b.3 {
                candidates += 1;
                if candidates > MAX_INTERSECTION_CANDIDATES {
                    return Err("intersection candidate budget exceeded");
                }
            }
        }
    }
    Ok(())
}
fn validate_output(s: &Shapes) -> Result<()> {
    if size(s) > MAX_OUTPUT_POINTS || s.len() > MAX_REGIONS {
        return Err("overlay output budget exceeded");
    }
    for shape in s {
        if shape.is_empty() {
            return Err("invalid overlay shape");
        }
        for (i, ring) in shape.iter().enumerate() {
            if ring.len() < 3
                || ring.iter().any(|p| {
                    p.x.unsigned_abs() > MAX_GRID_COORD as u64
                        || p.y.unsigned_abs() > MAX_GRID_COORD as u64
                })
            {
                return Err("invalid overlay contour");
            }
            let a = area2(ring);
            if (i == 0 && a <= 0) || (i > 0 && a >= 0) {
                return Err("invalid overlay orientation");
            }
        }
        if shape.iter().map(|r| area2(r)).sum::<i128>() <= 0 {
            return Err("nonpositive overlay area");
        }
    }
    Ok(())
}
fn area2(r: &[Grid]) -> i128 {
    r.iter()
        .zip(r.iter().cycle().skip(1))
        .map(|(a, b)| a.x as i128 * b.y as i128 - a.y as i128 * b.x as i128)
        .sum()
}
fn combine(a: &Shapes, b: &Shapes, rule: OverlayRule, budget: &mut Budget) -> Result<Shapes> {
    if a.is_empty() || b.is_empty() {
        return Ok(match rule {
            OverlayRule::Intersect => Vec::new(),
            OverlayRule::Difference => a.clone(),
            OverlayRule::InverseDifference => b.clone(),
            OverlayRule::Union | OverlayRule::Xor => {
                if a.is_empty() {
                    b.clone()
                } else {
                    a.clone()
                }
            }
            OverlayRule::Subject => a.clone(),
            OverlayRule::Clip => b.clone(),
        });
    }
    account(budget, size(a) + size(b))?;
    check_candidates(a.iter().chain(b.iter()).flatten().map(Vec::as_slice))?;
    let mut overlay = Overlay::<i64>::from_subj_and_clip(a, b);
    let out = overlay.overlay(rule, FillRule::NonZero);
    validate_output(&out)?;
    Ok(out)
}
fn split_region(a: &Shapes, b: &Shapes, budget: &mut Budget) -> Result<(Shapes, Shapes)> {
    if a.is_empty() || b.is_empty() {
        return Ok((a.clone(), Vec::new()));
    }
    account(budget, size(a) + size(b))?;
    check_candidates(a.iter().chain(b.iter()).flatten().map(Vec::as_slice))?;
    let mut overlay = Overlay::<i64>::from_subj_and_clip(a, b);
    let Some(graph) = overlay.build_graph_view(FillRule::NonZero) else {
        return Err("missing overlay graph");
    };
    let mut buffer = Default::default();
    let outside = graph.extract_shapes(OverlayRule::Difference, &mut buffer);
    let inside = graph.extract_shapes(OverlayRule::Intersect, &mut buffer);
    validate_output(&outside)?;
    validate_output(&inside)?;
    Ok((outside, inside))
}
// Incrementally refine mutually exclusive membership masks. This is a
// bounded overlay decomposition, not an exact general algebraic DCEL.
fn partition(inputs: &[Shapes], b: &mut Budget) -> Result<BTreeMap<Mask, Shapes>> {
    let mut regions = BTreeMap::<Mask, Shapes>::new();
    let mut occupied = Shapes::new();
    for (i, input) in inputs.iter().enumerate() {
        if input.is_empty() {
            continue;
        }
        let bit = 1 << i;
        let remaining = combine(input, &occupied, OverlayRule::Difference, b)?;
        let mut next = BTreeMap::new();
        let mut total = 0;
        for (mask, shape) in regions {
            let (outside, inside) = split_region(&shape, input, b)?;
            for (label, s) in [(mask, outside), (mask | bit, inside)] {
                if !s.is_empty() {
                    charge(
                        &mut total,
                        size(&s),
                        MAX_OUTPUT_POINTS,
                        "partition point budget exceeded",
                    )?;
                    next.insert(label, s);
                    if next.len() > MAX_REGIONS {
                        return Err("partition region budget exceeded");
                    }
                }
            }
        }
        if !remaining.is_empty() {
            charge(
                &mut total,
                size(&remaining),
                MAX_OUTPUT_POINTS,
                "partition point budget exceeded",
            )?;
            next.insert(bit, remaining);
            if next.len() > MAX_REGIONS {
                return Err("partition region budget exceeded");
            }
        }
        occupied = combine(&occupied, input, OverlayRule::Union, b)?;
        regions = next;
    }
    Ok(regions)
}
#[derive(Clone, Copy, Debug, Ord, PartialOrd, Eq, PartialEq)]
pub(crate) enum Label {
    Mask(Mask),
    Owner(usize),
    Paint(Rgb),
}
pub(crate) fn owner(mask: Mask, ops: &[Operand]) -> Option<usize> {
    (0..ops.len())
        .rev()
        .find(|&i| mask & (1 << i) != 0 && ops[i].fill.is_some())
}
pub(crate) fn label(op: Operation, mask: Mask, ops: &[Operand]) -> Option<(Label, Rgb)> {
    let top = owner(mask, ops)?;
    let paint = ops[top].fill?;
    match op {
        Operation::Divide => Some((Label::Mask(mask), paint)),
        Operation::Trim => Some((Label::Owner(top), paint)),
        Operation::Merge => Some((Label::Paint(paint), paint)),
        Operation::Crop => {
            let front = 1 << (ops.len() - 1);
            if mask & front == 0 {
                return None;
            }
            let below = owner(mask & !front, ops)?;
            Some((Label::Owner(below), ops[below].fill?))
        }
        _ => None,
    }
}
// Trim, Merge and Crop need only visible ownership. Traverse front to
// back and subtract painted occlusion instead of enumerating all masks.
fn visible(
    op: Operation,
    inputs: &[Shapes],
    ops: &[Operand],
    b: &mut Budget,
) -> Result<BTreeMap<Label, (Rgb, Shapes)>> {
    let mut groups = BTreeMap::<Label, (Rgb, Shapes)>::new();
    let mut occupied = Shapes::new();
    let count = if op == Operation::Crop {
        inputs.len() - 1
    } else {
        inputs.len()
    };
    for i in (0..count).rev() {
        let Some(paint) = ops[i].fill else {
            continue;
        };
        let candidate = if op == Operation::Crop {
            combine(
                &inputs[i],
                &inputs[inputs.len() - 1],
                OverlayRule::Intersect,
                b,
            )?
        } else {
            inputs[i].clone()
        };
        let remaining = combine(&candidate, &occupied, OverlayRule::Difference, b)?;
        occupied = combine(&occupied, &candidate, OverlayRule::Union, b)?;
        if remaining.is_empty() {
            continue;
        }
        let key = if op == Operation::Merge {
            Label::Paint(paint)
        } else {
            Label::Owner(i)
        };
        if let Some((_, existing)) = groups.get_mut(&key) {
            *existing = combine(existing, &remaining, OverlayRule::Union, b)?;
        } else {
            groups.insert(key, (paint, remaining));
        }
    }
    Ok(groups)
}
// Booth's algorithm for the lexicographically minimum cyclic rotation.
fn canonical_ring(r: &[Grid]) -> Vec<[i64; 2]> {
    let mut v: Vec<_> = r.iter().map(|p| [p.x, p.y]).collect();
    let n = v.len();
    let (mut i, mut j, mut k) = (0, 1, 0);
    while i < n && j < n && k < n {
        match v[(i + k) % n].cmp(&v[(j + k) % n]) {
            std::cmp::Ordering::Equal => k += 1,
            std::cmp::Ordering::Greater => {
                i += k + 1;
                if i == j {
                    i += 1;
                }
                k = 0;
            }
            std::cmp::Ordering::Less => {
                j += k + 1;
                if i == j {
                    j += 1;
                }
                k = 0;
            }
        }
    }
    v.rotate_left(i.min(j) % n);
    v
}
fn emit(s: Shapes, fill: Option<Rgb>, regions: &mut Vec<Region>, total: &mut usize) -> Result<()> {
    charge(
        total,
        size(&s),
        MAX_OUTPUT_POINTS,
        "result point budget exceeded",
    )?;
    if regions.len().saturating_add(s.len()) > MAX_REGIONS {
        return Err("result region budget exceeded");
    }
    for shape in s {
        let area = shape.iter().map(|r| area2(r)).sum::<i128>();
        let mut contours: Vec<_> = shape.iter().map(|r| canonical_ring(r)).collect();
        contours[1..].sort();
        regions.push(Region {
            contours,
            fill,
            area2_grid: area.to_string(),
        });
    }
    Ok(())
}
fn gcd(mut a: i64, mut b: i64) -> i64 {
    a = a.abs();
    b = b.abs();
    while b != 0 {
        let r = a % b;
        a = b;
        b = r;
    }
    a
}
type LineKey = (i64, i64, i128);
type EventMap = BTreeMap<i64, ([i64; 2], Vec<(usize, i32)>)>;
// Merge collinear edge intervals by integer line identity, split at every
// event, emit each atomic interval once, with the highest incident paint.
// This is the documented candidate Outline rule, not Adobe chain parity.
fn outline(parts: &BTreeMap<Mask, Shapes>, ops: &[Operand]) -> Result<Vec<OutlineEdge>> {
    let mut lines = BTreeMap::<LineKey, EventMap>::new();
    let mut count = 0;
    for (&mask, shapes) in parts {
        let Some(top) = owner(mask, ops) else {
            continue;
        };
        for ring in shapes.iter().flatten() {
            for (a, b) in ring.iter().zip(ring.iter().cycle().skip(1)) {
                let (dx, dy) = (b.x - a.x, b.y - a.y);
                if dx == 0 && dy == 0 {
                    continue;
                }
                charge(
                    &mut count,
                    1,
                    MAX_OUTPUT_POINTS,
                    "outline edge budget exceeded",
                )?;
                let d = gcd(dx, dy);
                let (mut ux, mut uy) = (dx / d, dy / d);
                if ux < 0 || (ux == 0 && uy < 0) {
                    ux = -ux;
                    uy = -uy;
                }
                let key = (ux, uy, ux as i128 * a.y as i128 - uy as i128 * a.x as i128);
                let param = |p: &Grid| if ux != 0 { p.x } else { p.y };
                let (lo, hi) = if param(a) < param(b) { (a, b) } else { (b, a) };
                let events = lines.entry(key).or_default();
                events
                    .entry(param(lo))
                    .or_insert_with(|| ([lo.x, lo.y], Vec::new()))
                    .1
                    .push((top, 1));
                events
                    .entry(param(hi))
                    .or_insert_with(|| ([hi.x, hi.y], Vec::new()))
                    .1
                    .push((top, -1));
            }
        }
    }
    let mut out = Vec::new();
    for (_, events) in lines {
        let mut active = [0i32; MAX_OPERANDS];
        let mut prior = None;
        for (_, (point, changes)) in events {
            if let Some(start) = prior {
                if let Some(top) = (0..ops.len()).rev().find(|&i| active[i] > 0) {
                    if out.len() >= MAX_OUTPUT_POINTS {
                        return Err("outline result budget exceeded");
                    }
                    out.push(OutlineEdge {
                        start,
                        end: point,
                        stroke: ops[top].fill.ok_or("missing outline paint")?,
                        width: 0,
                    });
                }
            }
            for (i, delta) in changes {
                active[i] += delta;
                if active[i] < 0 {
                    return Err("invalid outline interval");
                }
            }
            prior = Some(point);
        }
        if active.iter().any(|&n| n != 0) {
            return Err("unbalanced outline interval");
        }
    }
    out.sort_by_key(|e| (e.start, e.end, e.stroke));
    Ok(out)
}
pub fn execute(req: &BooleanRequest) -> Result<BooleanResult> {
    if req.operands.len() < 2 || req.operands.len() > MAX_OPERANDS {
        return Err("expected 2 to 16 operands");
    }
    if !req.grid_size.is_finite() || !(1e-9..=1.0).contains(&req.grid_size) {
        return Err("grid_size out of range");
    }
    if let Some(t) = req.curve_tolerance {
        if !t.is_finite() || t < req.grid_size || t > 100.0 {
            return Err("curve_tolerance must be >= grid_size and <= 100");
        }
    }
    let mut b = Budget::default();
    let inputs: Vec<_> = req
        .operands
        .iter()
        .map(|o| prepare(o, req.grid_size, req.curve_tolerance, &mut b))
        .collect::<Result<_>>()?;
    let mut regions = Vec::new();
    let mut edges = Vec::new();
    let mut total = 0;
    let op = req.operation;
    match op {
        Operation::Union
        | Operation::Intersection
        | Operation::Difference
        | Operation::MinusBack
        | Operation::Xor => {
            let start = if op == Operation::MinusBack {
                inputs.len() - 1
            } else {
                0
            };
            let mut result = inputs[start].clone();
            let rule = match op {
                Operation::Union => OverlayRule::Union,
                Operation::Intersection => OverlayRule::Intersect,
                Operation::Xor => OverlayRule::Xor,
                _ => OverlayRule::Difference,
            };
            for (i, input) in inputs.iter().enumerate() {
                if i != start {
                    result = combine(&result, input, rule, &mut b)?;
                }
            }
            let paint = req.operands[if op == Operation::Difference {
                0
            } else {
                inputs.len() - 1
            }]
            .fill;
            emit(result, paint, &mut regions, &mut total)?;
        }
        Operation::Trim | Operation::Merge | Operation::Crop => {
            for (_, (paint, shapes)) in visible(op, &inputs, &req.operands, &mut b)? {
                emit(shapes, Some(paint), &mut regions, &mut total)?;
            }
        }
        Operation::Divide | Operation::Outline => {
            let parts = partition(&inputs, &mut b)?;
            if op == Operation::Outline {
                edges = outline(&parts, &req.operands)?;
            } else {
                let mut groups = BTreeMap::<Label, (Rgb, Shapes)>::new();
                for (mask, shape) in parts {
                    if let Some((key, paint)) = label(op, mask, &req.operands) {
                        if let Some((_, existing)) = groups.get_mut(&key) {
                            *existing = combine(existing, &shape, OverlayRule::Union, &mut b)?;
                        } else {
                            groups.insert(key, (paint, shape));
                        }
                    }
                }
                for (_, (paint, shapes)) in groups {
                    emit(shapes, Some(paint), &mut regions, &mut total)?;
                }
            }
        }
    }
    regions.sort_by(|a, b| a.contours.cmp(&b.contours).then(a.fill.cmp(&b.fill)));
    Ok(BooleanResult {
        operation: op,
        grid_size: req.grid_size,
        geometry: if b.linearized {
            "linearized"
        } else {
            "polygon"
        },
        curve_tolerance: if b.linearized {
            req.curve_tolerance
        } else {
            None
        },
        collapsed_vertices: b.collapsed,
        regions,
        outline_chains: outline_chains(&edges),
        edges,
        outline_experimental: op == Operation::Outline,
        overlay_calls: b.calls,
    })
}
pub fn execute_json(input: &str) -> std::result::Result<String, String> {
    if input.len() > MAX_JSON_BYTES {
        return Err("input too large".into());
    }
    let req: BooleanRequest = serde_json::from_str(input).map_err(|e| e.to_string())?;
    serde_json::to_string(&execute(&req).map_err(str::to_owned)?).map_err(|e| e.to_string())
}
#[cfg(target_arch = "wasm32")]
#[wasm_bindgen::prelude::wasm_bindgen]
pub fn boolean_wasm(input: &str) -> std::result::Result<String, wasm_bindgen::JsValue> {
    execute_json(input).map_err(|e| wasm_bindgen::JsValue::from_str(&e))
}

/// Divide a single filled operand by finite, open centerlines.
/// Cutter contours are NOT implicitly closed, and have no fill or width.
#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SliceRequest {
    pub subject: Operand,
    pub cutters: Vec<Contour>,
    #[serde(default = "default_grid")]
    pub grid_size: f64,
    pub curve_tolerance: Option<f64>,
}
#[derive(Clone, Debug, Serialize)]
pub struct SliceResult {
    pub grid_size: f64,
    pub geometry: &'static str,
    pub regions: Vec<Region>,
    pub before_area2_grid: String,
    pub after_area2_grid: String,
    pub collapsed_vertices: usize,
}
pub fn slice(req: &SliceRequest) -> Result<SliceResult> {
    use i_overlay::string::slice::IntSlice;
    if !req.grid_size.is_finite() || !(1e-9..=1.0).contains(&req.grid_size) {
        return Err("grid_size out of range");
    }
    if req.cutters.is_empty() || req.cutters.len() > MAX_REGIONS {
        return Err("expected 1 to 512 cutters");
    }
    if let Some(t) = req.curve_tolerance {
        if !t.is_finite() || t < req.grid_size || t > 100.0 {
            return Err("curve_tolerance must be >= grid_size and <= 100");
        }
    }
    let mut b = Budget::default();
    let subject = prepare(&req.subject, req.grid_size, req.curve_tolerance, &mut b)?;
    let mut paths = Vec::new();
    for c in &req.cutters {
        let mut out = Vec::new();
        match c {
            Contour::Polygon { points } => {
                charge(
                    &mut b.input,
                    points.len(),
                    MAX_INPUT_POINTS,
                    "input point budget exceeded",
                )?;
                for &p in points {
                    append_point(&mut out, p, req.grid_size, &mut b)?;
                }
            }
            Contour::Cubic { segments } => {
                let tol = req
                    .curve_tolerance
                    .ok_or("cubic cutter requires explicit curve_tolerance")?;
                b.linearized = true;
                if segments.is_empty() {
                    return Err("empty cubic cutter");
                }
                charge(
                    &mut b.input,
                    segments.len().saturating_mul(4),
                    MAX_INPUT_POINTS,
                    "input point budget exceeded",
                )?;
                for (i, c) in segments.iter().enumerate() {
                    if !valid(c) {
                        return Err("invalid cubic cutter");
                    }
                    if i > 0 && segments[i - 1][3] != c[0] {
                        return Err("discontinuous cubic cutter");
                    }
                    flatten(c, flat_depth(c, tol)?, req.grid_size, &mut out, &mut b)?;
                }
                append_point(
                    &mut out,
                    segments.last().ok_or("empty cubic cutter")?[3],
                    req.grid_size,
                    &mut b,
                )?;
            }
        }
        if out.len() < 2 || out.first() == out.last() {
            return Err("cutter must be nondegenerate and open");
        }
        paths.push(out);
    }
    let before = subject.iter().flatten().map(|r| area2(r)).sum::<i128>();
    account(
        &mut b,
        size(&subject) + paths.iter().map(Vec::len).sum::<usize>(),
    )?;
    // The candidate check conservatively includes an artificial closing
    // segment for admission only; the actual slice receives open paths.
    check_candidates(
        subject
            .iter()
            .flatten()
            .map(Vec::as_slice)
            .chain(paths.iter().map(Vec::as_slice)),
    )?;
    let output = subject.slice_by_paths(&paths, FillRule::NonZero);
    validate_output(&output)?;
    let after = output.iter().flatten().map(|r| area2(r)).sum::<i128>();
    // Snapping a new crossing can shift non-grid-aligned boundaries.
    // Expose area drift rather than falsely promise exact conservation.
    if before > 0 && after <= 0 {
        return Err("slice unexpectedly lost subject");
    }
    let mut regions = Vec::new();
    emit(output, req.subject.fill, &mut regions, &mut 0)?;
    regions.sort_by(|a, b| a.contours.cmp(&b.contours));
    Ok(SliceResult {
        grid_size: req.grid_size,
        geometry: if b.linearized {
            "linearized"
        } else {
            "polygon"
        },
        regions,
        before_area2_grid: before.to_string(),
        after_area2_grid: after.to_string(),
        collapsed_vertices: b.collapsed,
    })
}
