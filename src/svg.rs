//! Bounded SVG solid-fill geometry adapter. SVG user-space coordinates are retained.
use crate::{
    boolean::{self, Contour, Operand, Operation, Winding},
    curves, Cubic, Point, Result, MAX_COORD,
};
use kurbo::{Affine, BezPath, PathEl, Point as KPoint};
use roxmltree::{Document, Node};
use serde::{Deserialize, Serialize};
use std::fmt::Write;

#[path = "svg_document.rs"]
mod document;

const NS: &str = "http://www.w3.org/2000/svg";
const MAX_NODES: u32 = 4096;
const MAX_SEGMENTS: usize = 2048;

#[derive(Clone, Copy)]
struct Style {
    fill: Option<[u8; 3]>,
    winding: Winding,
    stroke: bool,
}
impl Default for Style {
    fn default() -> Self {
        Self {
            fill: Some([0; 3]),
            winding: Winding::NonZero,
            stroke: false,
        }
    }
}
fn property(s: &mut Style, name: &str, value: &str) -> Result<()> {
    let v = value.trim();
    match name {
        "fill" => {
            if v != "inherit" {
                s.fill = if v == "none" {
                    None
                } else {
                    let c: svgtypes::Color = v.parse().map_err(|_| "unsupported SVG fill")?;
                    if c.alpha != 255 {
                        return Err("SVG alpha is unsupported");
                    }
                    Some([c.red, c.green, c.blue])
                };
            }
        }
        "fill-rule" => {
            s.winding = match v {
                "nonzero" => Winding::NonZero,
                "evenodd" => Winding::EvenOdd,
                "inherit" => s.winding,
                _ => return Err("invalid SVG fill-rule"),
            }
        }
        "stroke" => {
            if v != "inherit" {
                s.stroke = v != "none";
            }
        }
        "opacity" | "fill-opacity" | "stroke-opacity" => {
            if v != "1" && v != "inherit" {
                return Err("SVG opacity is unsupported");
            }
        }
        "display" | "visibility" => {
            if !matches!(v, "inline" | "visible" | "inherit") {
                return Err("SVG visibility is unsupported");
            }
        }
        _ => return Err("unsupported SVG style property"),
    }
    Ok(())
}
fn style(n: Node<'_, '_>, mut s: Style) -> Result<Style> {
    for name in [
        "fill",
        "fill-rule",
        "stroke",
        "opacity",
        "fill-opacity",
        "stroke-opacity",
        "display",
        "visibility",
    ] {
        if let Some(v) = n.attribute(name) {
            property(&mut s, name, v)?;
        }
    }
    if let Some(css) = n.attribute("style") {
        for item in css.split(';').filter(|v| !v.trim().is_empty()) {
            let (name, value) = item.split_once(':').ok_or("invalid SVG inline style")?;
            property(&mut s, name.trim(), value)?;
        }
    }
    Ok(s)
}
fn num(n: Node<'_, '_>, name: &str, default: Option<f64>) -> Result<f64> {
    let v = match n.attribute(name) {
        Some(x) => x
            .trim()
            .strip_suffix("px")
            .unwrap_or(x.trim())
            .parse::<f64>()
            .map_err(|_| "invalid SVG user-space length")?,
        None => default.ok_or("missing SVG geometry attribute")?,
    };
    if !v.is_finite() || v.abs() > MAX_COORD {
        return Err("SVG coordinate out of range");
    }
    Ok(v)
}
fn coord(p: KPoint) -> Result<Point> {
    if !p.x.is_finite() || !p.y.is_finite() || p.x.abs() > MAX_COORD || p.y.abs() > MAX_COORD {
        return Err("SVG transformed coordinate out of range");
    }
    Ok([p.x, p.y])
}
fn line(a: Point, b: Point) -> Cubic {
    [a, a, b, b]
}
fn finish(
    out: &mut Vec<Contour>,
    seg: &mut Vec<Cubic>,
    start: Point,
    last: Point,
    count: &mut usize,
) -> Result<()> {
    if seg.is_empty() {
        return Ok(());
    }
    if start != last {
        seg.push(line(last, start));
    }
    *count = count
        .checked_add(seg.len())
        .ok_or("SVG segment budget exceeded")?;
    if *count > MAX_SEGMENTS {
        return Err("SVG segment budget exceeded");
    }
    let seg = std::mem::take(seg);
    if seg.iter().all(|c| c[0] == c[1] && c[2] == c[3]) {
        out.push(Contour::Polygon {
            points: seg.iter().map(|c| c[0]).collect(),
        });
    } else {
        out.push(Contour::Cubic { segments: seg });
    }
    Ok(())
}
fn path(d: &str, transform: Affine, count: &mut usize) -> Result<Vec<Contour>> {
    // Validate complete SVG grammar before using kurbo's cubic arc conversion.
    if d.len() > 262144 {
        return Err("SVG path data budget exceeded");
    }
    for (i, s) in svgtypes::PathParser::from(d).enumerate() {
        if i >= MAX_SEGMENTS {
            return Err("SVG path command budget exceeded");
        }
        s.map_err(|_| "invalid SVG path data")?;
    }
    let p = BezPath::from_svg(d).map_err(|_| "invalid SVG path data")?;
    let (mut start, mut last) = ([0.; 2], [0.; 2]);
    let mut seg = Vec::new();
    let mut out = Vec::new();
    let mut started = false;
    for el in p.elements() {
        match *el {
            PathEl::MoveTo(p) => {
                finish(&mut out, &mut seg, start, last, count)?;
                start = coord(transform * p)?;
                last = start;
                started = true;
            }
            PathEl::LineTo(p) => {
                if !started {
                    return Err("SVG path missing moveto");
                }
                let end = coord(transform * p)?;
                if last != end {
                    seg.push(line(last, end));
                }
                last = end;
            }
            PathEl::QuadTo(p, q) => {
                if !started {
                    return Err("SVG path missing moveto");
                }
                let a = coord(transform * p)?;
                let end = coord(transform * q)?;
                let c1 = std::array::from_fn(|i| last[i] + (a[i] - last[i]) * 2. / 3.);
                let c2 = std::array::from_fn(|i| end[i] + (a[i] - end[i]) * 2. / 3.);
                seg.push([last, c1, c2, end]);
                last = end;
            }
            PathEl::CurveTo(p, q, r) => {
                if !started {
                    return Err("SVG path missing moveto");
                }
                let end = coord(transform * r)?;
                seg.push([last, coord(transform * p)?, coord(transform * q)?, end]);
                last = end;
            }
            PathEl::ClosePath => {
                finish(&mut out, &mut seg, start, last, count)?;
                last = start;
            }
        }
        if seg.len() + *count > MAX_SEGMENTS {
            return Err("SVG segment budget exceeded");
        }
    }
    finish(&mut out, &mut seg, start, last, count)?;
    Ok(out)
}
fn shape(n: Node<'_, '_>) -> Result<String> {
    let x = || num(n, "x", Some(0.));
    let y = || num(n, "y", Some(0.));
    match n.tag_name().name() {
        "path" => Ok(n.attribute("d").unwrap_or("").to_owned()),
        "rect" => {
            let (x, y, w, h) = (x()?, y()?, num(n, "width", None)?, num(n, "height", None)?);
            if w < 0. || h < 0. {
                return Err("negative SVG rectangle dimensions");
            }
            if w == 0. || h == 0. {
                return Ok(String::new());
            }
            let rx = num(n, "rx", None).or_else(|e| {
                if n.attribute("rx").is_none() {
                    num(n, "ry", Some(0.))
                } else {
                    Err(e)
                }
            })?;
            let ry = num(n, "ry", Some(rx))?;
            if rx < 0. || ry < 0. {
                return Err("negative SVG corner radius");
            }
            let (rx, ry) = (rx.min(w / 2.), ry.min(h / 2.));
            let (r, b) = (x + w, y + h);
            if rx == 0. || ry == 0. {
                return Ok(format!("M{x} {y}H{r}V{b}H{x}Z"));
            }
            Ok(format!("M{} {y}H{}A{rx} {ry} 0 0 1 {r} {}V{}A{rx} {ry} 0 0 1 {} {b}H{}A{rx} {ry} 0 0 1 {x} {}V{}A{rx} {ry} 0 0 1 {} {y}Z",x+rx,r-rx,y+ry,b-ry,r-rx,x+rx,b-ry,y+ry,x+rx))
        }
        "circle" | "ellipse" => {
            let (x, y) = (num(n, "cx", Some(0.))?, num(n, "cy", Some(0.))?);
            let (rx, ry) = if n.tag_name().name() == "circle" {
                let r = num(n, "r", None)?;
                (r, r)
            } else {
                (num(n, "rx", None)?, num(n, "ry", None)?)
            };
            if rx < 0. || ry < 0. {
                return Err("negative SVG radius");
            }
            if rx == 0. || ry == 0. {
                return Ok(String::new());
            }
            Ok(format!(
                "M{} {y}A{rx} {ry} 0 1 0 {} {y}A{rx} {ry} 0 1 0 {} {y}Z",
                x + rx,
                x - rx,
                x + rx
            ))
        }
        "polygon" | "polyline" => {
            let mut nums = svgtypes::NumberListParser::from(n.attribute("points").unwrap_or(""));
            let mut d = String::new();
            let mut count = 0;
            while let Some(x) = nums.next() {
                let x = x.map_err(|_| "invalid SVG points")?;
                let y = nums
                    .next()
                    .ok_or("odd SVG point coordinates")?
                    .map_err(|_| "invalid SVG points")?;
                count += 1;
                if count > MAX_SEGMENTS {
                    return Err("SVG point budget exceeded");
                }
                write!(d, "{}{} {}", if count == 1 { "M" } else { "L" }, x, y).unwrap();
            }
            Ok(d)
        }
        "line" => Ok(String::new()), // A line has no filled area.
        _ => Err("unsupported SVG element"),
    }
}
fn walk(
    n: Node<'_, '_>,
    parent: Affine,
    inherited: Style,
    depth: usize,
    out: &mut Vec<Operand>,
    count: &mut usize,
) -> Result<()> {
    if depth > 64 {
        return Err("SVG nesting budget exceeded");
    }
    if n.tag_name().namespace().is_some_and(|v| v != NS) {
        return Err("unsupported SVG namespace");
    }
    let tag = n.tag_name().name();
    if matches!(tag, "title" | "desc" | "metadata") {
        return Ok(());
    }
    for a in n.attributes() {
        // Reject appearance-affecting features rather than silently misrepresenting them.
        if !matches!(
            a.name(),
            "id" | "version"
                | "width"
                | "height"
                | "viewBox"
                | "preserveAspectRatio"
                | "x"
                | "y"
                | "rx"
                | "ry"
                | "r"
                | "cx"
                | "cy"
                | "x1"
                | "y1"
                | "x2"
                | "y2"
                | "d"
                | "points"
                | "transform"
                | "style"
                | "fill"
                | "fill-rule"
                | "stroke"
                | "stroke-width"
                | "stroke-linejoin"
                | "stroke-linecap"
                | "stroke-miterlimit"
                | "stroke-dasharray"
                | "stroke-dashoffset"
                | "opacity"
                | "fill-opacity"
                | "stroke-opacity"
                | "display"
                | "visibility"
        ) {
            return Err("unsupported SVG attribute");
        }
        if a.namespace().is_some() {
            return Err("unsupported SVG namespaced attribute");
        }
    }
    let local = if let Some(t) = n.attribute("transform") {
        let t: svgtypes::Transform = t.parse().map_err(|_| "invalid SVG transform")?;
        Affine::new([t.a, t.b, t.c, t.d, t.e, t.f])
    } else {
        Affine::IDENTITY
    };
    let m = parent * local;
    if m.as_coeffs()
        .iter()
        .any(|v| !v.is_finite() || v.abs() > 1e12)
    {
        return Err("SVG transform out of range");
    }
    let s = style(n, inherited)?;
    if tag == "g" || (tag == "svg" && depth == 0) {
        for c in n.children().filter(Node::is_element) {
            walk(c, m, s, depth + 1, out, count)?;
        }
    } else {
        if s.stroke {
            return Err("SVG strokes must be expanded before Boolean operations");
        }
        let d = shape(n)?;
        if n.children().any(|c| {
            c.is_element() && !matches!(c.tag_name().name(), "title" | "desc" | "metadata")
        }) {
            return Err("unsupported SVG shape child");
        }
        if let Some(fill) = s.fill {
            let contours = path(&d, m, count)?;
            if !contours.is_empty() {
                if out.len() >= boolean::MAX_OPERANDS {
                    return Err("SVG operand budget exceeded");
                }
                out.push(Operand {
                    contours,
                    winding: s.winding,
                    fill: Some(fill),
                });
            }
        }
    }
    Ok(())
}
/// Parse one SVG in document user units; each visible shape is one ordered operand.
pub fn import(svg: &str) -> Result<Vec<Operand>> {
    if svg.len() > boolean::MAX_JSON_BYTES {
        return Err("SVG input too large");
    }
    let doc = Document::parse_with_options(
        svg,
        roxmltree::ParsingOptions {
            allow_dtd: false,
            nodes_limit: MAX_NODES,
            ..Default::default()
        },
    )
    .map_err(|_| "invalid or oversized SVG XML")?;
    let root = doc.root_element();
    if root.tag_name().name() != "svg" {
        return Err("expected SVG root");
    }
    let mut out = Vec::new();
    walk(
        root,
        Affine::IDENTITY,
        Style::default(),
        0,
        &mut out,
        &mut 0,
    )?;
    Ok(out)
}

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Backend {
    Grid,
    Curves,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SvgRequest {
    #[serde(default)]
    pub document: bool,
    #[serde(default)]
    pub retain_appearance: bool,
    #[serde(default)]
    pub fonts_base64: Vec<String>,
    pub default_font_family: Option<String>,
    pub svg: String,
    pub operation: Operation,
    pub backend: Backend,
    pub grid_size: Option<f64>,
    pub curve_tolerance: Option<f64>,
    pub epsilon: Option<f64>,
}
#[derive(Serialize)]
pub struct SvgResult {
    pub svg: String,
    pub result: serde_json::Value,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub appearance_semantics: Option<&'static str>,
    #[serde(skip_serializing_if = "std::collections::BTreeMap::is_empty")]
    pub paint_definitions: std::collections::BTreeMap<String, String>,
}
#[derive(Default)]
struct Writer {
    body: String,
    bounds: Option<[f64; 4]>,
    outlined: bool,
    paints: document::PaintRegistry,
    clip_paths: String,
    retain_appearance: bool,
}
impl Writer {
    fn p(&mut self, p: Point) -> String {
        let b = self.bounds.get_or_insert([p[0], p[1], p[0], p[1]]);
        b[0] = b[0].min(p[0]);
        b[1] = b[1].min(p[1]);
        b[2] = b[2].max(p[0]);
        b[3] = b[3].max(p[1]);
        format!(
            "{} {}",
            if p[0] == 0. { 0. } else { p[0] },
            if p[1] == 0. { 0. } else { p[1] }
        )
    }
    fn polygon(&mut self, d: &mut String, points: &[[i64; 2]], g: f64, closed: bool) {
        for (i, p) in points.iter().enumerate() {
            let p = self.p([p[0] as f64 * g, p[1] as f64 * g]);
            write!(d, "{}{p}", if i == 0 { "M" } else { "L" }).unwrap();
        }
        if closed {
            d.push('Z');
        }
    }
    fn cubic(&mut self, d: &mut String, segs: &[Cubic], closed: bool) {
        if let Some(c) = segs.first() {
            write!(d, "M{}", self.p(c[0])).unwrap();
        }
        for c in segs {
            if c[0] == c[1] && c[2] == c[3] {
                write!(d, "L{}", self.p(c[3])).unwrap();
            } else {
                write!(d, "C{} {} {}", self.p(c[1]), self.p(c[2]), self.p(c[3])).unwrap();
            }
        }
        if closed {
            d.push('Z');
        }
    }
    fn emit(&mut self, d: &str, color: Option<[u8; 3]>, stroke: bool) {
        if self.retain_appearance {
            if !stroke {
                writeln!(self.clip_paths, "<path d=\"{d}\" clip-rule=\"nonzero\"/>").unwrap();
            }
            return;
        }
        let paint = color
            .map(|rgb| {
                if let Some(id) = self.paints.reference(rgb) {
                    format!("url(#{id})")
                } else {
                    let [r, g, b] = rgb;
                    format!("#{r:02x}{g:02x}{b:02x}")
                }
            })
            .unwrap_or_else(|| "none".into());
        if stroke {
            self.outlined = true;
            writeln!(
                self.body,
                "<path d=\"{d}\" fill=\"none\" stroke=\"{paint}\" stroke-width=\"1\"/>"
            )
            .unwrap();
        } else {
            writeln!(
                self.body,
                "<path d=\"{d}\" fill=\"{paint}\" fill-rule=\"nonzero\"/>"
            )
            .unwrap();
        }
    }
    fn finish_retained(self, doc: document::RetainedDocument) -> String {
        // All source content keeps its original compositing context. The
        // outer clip represents the computed vector set, not an alpha mask.
        format!("<svg xmlns=\"{NS}\" width=\"{}\" height=\"{}\" viewBox=\"0 0 {} {}\"><defs><clipPath id=\"pf-result-clip\" clipPathUnits=\"userSpaceOnUse\">{}</clipPath></defs><g clip-path=\"url(#pf-result-clip)\">{}</g></svg>",doc.width,doc.height,doc.width,doc.height,self.clip_paths,doc.svg)
    }
    fn finish(self) -> String {
        let [mut x, mut y, mut r, mut b] = self.bounds.unwrap_or([0., 0., 1., 1.]);
        if self.outlined {
            x -= 2.;
            y -= 2.;
            r += 2.;
            b += 2.;
        }
        let defs = self.paints.definitions().into_values().collect::<String>();
        let defs = if defs.is_empty() {
            String::new()
        } else {
            format!("<defs>{defs}</defs>\n")
        };
        format!(
            "<svg xmlns=\"{NS}\" viewBox=\"{x} {y} {} {}\">\n{defs}{}</svg>\n",
            (r - x).max(1e-9),
            (b - y).max(1e-9),
            self.body
        )
    }
}
pub fn execute(req: &SvgRequest) -> std::result::Result<SvgResult, String> {
    if req.retain_appearance && !req.document {
        return Err("retained appearance requires document mode".into());
    }
    if req.retain_appearance
        && !matches!(
            req.operation,
            Operation::Union
                | Operation::Intersection
                | Operation::Difference
                | Operation::MinusBack
                | Operation::Xor
        )
    {
        return Err("retained appearance supports set operations only; paint-ownership operations require destructive mode".into());
    }
    let (operands, paints, retained) = if req.document {
        let imported = document::import_document(req)?;
        (imported.operands, imported.paints, imported.retained)
    } else {
        if !req.fonts_base64.is_empty() || req.default_font_family.is_some() {
            return Err("font options require document mode".into());
        }
        (
            import(&req.svg).map_err(str::to_owned)?,
            document::PaintRegistry::default(),
            None,
        )
    };
    let mut w = Writer {
        paints,
        retain_appearance: req.retain_appearance,
        ..Default::default()
    };
    let mut result = match req.backend {
        Backend::Grid => {
            if req.epsilon.is_some() {
                return Err("epsilon belongs to the curve backend".into());
            }
            let r = boolean::execute(&boolean::BooleanRequest {
                operation: req.operation,
                operands,
                grid_size: req.grid_size.unwrap_or(1e-6),
                curve_tolerance: req.curve_tolerance,
            })
            .map_err(str::to_owned)?;
            for region in &r.regions {
                let mut d = String::new();
                for ring in &region.contours {
                    w.polygon(&mut d, ring, r.grid_size, true);
                }
                w.emit(&d, region.fill, false);
            }
            for chain in &r.outline_chains {
                let mut d = String::new();
                w.polygon(&mut d, &chain.points, r.grid_size, chain.closed);
                w.emit(&d, Some(chain.stroke), true);
            }
            serde_json::to_value(r)
        }
        Backend::Curves => {
            if req.grid_size.is_some() || req.curve_tolerance.is_some() {
                return Err("grid options belong to the grid backend".into());
            }
            let r = curves::execute(&curves::CurveRequest {
                operation: req.operation,
                operands,
                epsilon: req.epsilon.ok_or("curve backend requires epsilon")?,
            })
            .map_err(str::to_owned)?;
            for region in &r.regions {
                let mut d = String::new();
                for ring in &region.contours {
                    w.cubic(&mut d, ring, true);
                }
                w.emit(&d, region.fill, false);
            }
            for chain in &r.outline_chains {
                let mut d = String::new();
                w.cubic(&mut d, &chain.segments, chain.closed);
                w.emit(&d, Some(chain.stroke), true);
            }
            serde_json::to_value(r)
        }
    }
    .map_err(|e| e.to_string())?;
    w.paints.rewrite_result(&mut result);
    let paint_definitions = w.paints.definitions();
    let (svg, appearance_semantics) = if let Some(doc) = retained {
        if let Some(regions) = result
            .get_mut("regions")
            .and_then(serde_json::Value::as_array_mut)
        {
            for region in regions {
                region["fill"] = serde_json::Value::Null;
            }
        }
        (
            w.finish_retained(doc),
            Some("source-composite-clipped-to-geometric-set"),
        )
    } else {
        (w.finish(), None)
    };
    Ok(SvgResult {
        svg,
        result,
        paint_definitions,
        appearance_semantics,
    })
}
pub fn execute_json(input: &str) -> std::result::Result<String, String> {
    if input.len() > boolean::MAX_JSON_BYTES {
        return Err("input too large".into());
    }
    let req: SvgRequest = serde_json::from_str(input).map_err(|e| e.to_string())?;
    serde_json::to_string(&execute(&req)?).map_err(|e| e.to_string())
}
#[cfg(target_arch = "wasm32")]
#[wasm_bindgen::prelude::wasm_bindgen]
pub fn svg_wasm(input: &str) -> std::result::Result<String, wasm_bindgen::JsValue> {
    execute_json(input).map_err(|e| wasm_bindgen::JsValue::from_str(&e))
}
