//! SVG document normalization. The strict f64 path adapter remains available.
use super::{
    boolean, coord, curves, finish, line, Affine, Backend, Contour, Cubic, Operand, Operation,
    Point, SvgRequest, Winding, MAX_NODES, MAX_SEGMENTS, NS,
};
use roxmltree::{Document, ParsingOptions};
use usvg::{tiny_skia_path as sk, Group, Node, Paint, PaintOrder, Path};
type R<T> = Result<T, String>;
const MAX_VISITS: usize = 4096;
const MAX_CLIP_OPS: usize = 64;
const MAX_CLIP_DEPTH: usize = 16;

fn affine(t: sk::Transform) -> Affine {
    Affine::new([
        t.sx as f64,
        t.ky as f64,
        t.kx as f64,
        t.sy as f64,
        t.tx as f64,
        t.ty as f64,
    ])
}
fn point(m: Affine, p: sk::Point) -> R<Point> {
    coord(m * kurbo::Point::new(p.x as f64, p.y as f64)).map_err(str::to_owned)
}
fn contours(path: &sk::Path, m: Affine, count: &mut usize) -> R<Vec<Contour>> {
    let mut out = Vec::new();
    let mut seg: Vec<Cubic> = Vec::new();
    let (mut start, mut last) = ([0.; 2], [0.; 2]);
    for el in path.segments() {
        match el {
            sk::PathSegment::MoveTo(p) => {
                finish(&mut out, &mut seg, start, last, count)?;
                start = point(m, p)?;
                last = start;
            }
            sk::PathSegment::LineTo(p) => {
                let end = point(m, p)?;
                if last != end {
                    seg.push(line(last, end));
                }
                last = end;
            }
            sk::PathSegment::QuadTo(p, q) => {
                let a = point(m, p)?;
                let end = point(m, q)?;
                let c1 = std::array::from_fn(|i| last[i] + (a[i] - last[i]) * 2. / 3.);
                let c2 = std::array::from_fn(|i| end[i] + (a[i] - end[i]) * 2. / 3.);
                seg.push([last, c1, c2, end]);
                last = end;
            }
            sk::PathSegment::CubicTo(p, q, r) => {
                let end = point(m, r)?;
                seg.push([last, point(m, p)?, point(m, q)?, end]);
                last = end;
            }
            sk::PathSegment::Close => {
                finish(&mut out, &mut seg, start, last, count)?;
                last = start;
            }
        }
        if seg.len().saturating_add(*count) > MAX_SEGMENTS {
            return Err("SVG segment budget exceeded".into());
        }
    }
    finish(&mut out, &mut seg, start, last, count)?;
    // Zero-area straight subpaths are not filled. Do not discard self-intersecting
    // polygons merely because their algebraic area is zero.
    out.retain(|c| match c {
        Contour::Polygon { points } => {
            points.len() >= 3
                && points.iter().skip(2).any(|p| {
                    let a = points[0];
                    let b = points[1];
                    (b[0] - a[0]) * (p[1] - a[1]) != (b[1] - a[1]) * (p[0] - a[0])
                })
        }
        Contour::Cubic { .. } => true,
    });
    Ok(out)
}
#[derive(Default)]
pub(super) struct PaintRegistry {
    reserved: std::collections::BTreeSet<[u8; 3]>,
    entries: std::collections::BTreeMap<[u8; 3], (String, String)>,
    by_definition: std::collections::BTreeMap<String, [u8; 3]>,
    next: u32,
}
impl PaintRegistry {
    fn collect(&mut self, g: &Group, visits: &mut usize, depth: usize) -> R<()> {
        if depth > 64 {
            return Err("SVG paint collection depth exceeded".into());
        }
        for n in g.children() {
            *visits += 1;
            if *visits > MAX_VISITS {
                return Err("SVG paint collection budget exceeded".into());
            }
            match n {
                Node::Group(g) => self.collect(g, visits, depth + 1)?,
                Node::Text(t) => self.collect(t.flattened(), visits, depth + 1)?,
                Node::Path(p) => {
                    for paint in p
                        .fill()
                        .map(|f| f.paint())
                        .into_iter()
                        .chain(p.stroke().map(|s| s.paint()))
                    {
                        if let Paint::Color(c) = paint {
                            self.reserved.insert([c.red, c.green, c.blue]);
                        }
                    }
                }
                Node::Image(_) => {}
            }
        }
        Ok(())
    }
    fn color(&mut self, p: &Paint, opacity: f32, m: Affine) -> R<Option<[u8; 3]>> {
        use std::fmt::Write;
        if opacity == 0. {
            return Ok(None);
        }
        if opacity != 1. {
            return Err(
                "partial SVG paint opacity is not representable by opaque Boolean operands".into(),
            );
        }
        if let Paint::Color(c) = p {
            return Ok(Some([c.red, c.green, c.blue]));
        }
        let (tag, attrs, base) = match p {
            Paint::LinearGradient(g) => (
                "linearGradient",
                format!(
                    "x1=\"{}\" y1=\"{}\" x2=\"{}\" y2=\"{}\"",
                    g.x1(),
                    g.y1(),
                    g.x2(),
                    g.y2()
                ),
                &***g,
            ),
            Paint::RadialGradient(g) => (
                "radialGradient",
                format!(
                    "cx=\"{}\" cy=\"{}\" r=\"{}\" fx=\"{}\" fy=\"{}\" fr=\"{}\"",
                    g.cx(),
                    g.cy(),
                    g.r().get(),
                    g.fx(),
                    g.fy(),
                    g.fr().get()
                ),
                &***g,
            ),
            Paint::Pattern(_) => {
                return Err("SVG pattern paint requires a separate appearance model".into())
            }
            Paint::Color(_) => unreachable!(),
        };
        let [a, b, c, d, e, f] = (m * affine(base.transform())).as_coeffs();
        if [a, b, c, d, e, f]
            .iter()
            .any(|x| !x.is_finite() || x.abs() > 1e12)
        {
            return Err("SVG gradient transform out of range".into());
        }
        let spread = match base.spread_method() {
            usvg::SpreadMethod::Pad => "pad",
            usvg::SpreadMethod::Reflect => "reflect",
            usvg::SpreadMethod::Repeat => "repeat",
        };
        if base.stops().len() > 256 {
            return Err("SVG gradient stop budget exceeded".into());
        }
        let mut inner = String::new();
        for s in base.stops() {
            if s.opacity().get() != 1. {
                return Err("translucent gradient stops require compositing support".into());
            }
            let c = s.color();
            write!(
                inner,
                "<stop offset=\"{}\" stop-color=\"#{:02x}{:02x}{:02x}\"/>",
                s.offset().get(),
                c.red,
                c.green,
                c.blue
            )
            .unwrap();
        }
        let def=format!("<{tag} id=\"__PF_ID__\" gradientUnits=\"userSpaceOnUse\" {attrs} gradientTransform=\"matrix({a} {b} {c} {d} {e} {f})\" spreadMethod=\"{spread}\">{inner}</{tag}>");
        if let Some(t) = self.by_definition.get(&def) {
            return Ok(Some(*t));
        }
        if self.entries.len() >= boolean::MAX_OPERANDS {
            return Err("SVG gradient paint budget exceeded".into());
        }
        let token = loop {
            self.next = self.next.checked_add(1).ok_or("SVG paint token overflow")?;
            if self.next > 0xffffff {
                return Err("SVG paint token overflow".into());
            }
            let token = [
                (self.next >> 16) as u8,
                (self.next >> 8) as u8,
                self.next as u8,
            ];
            if !self.reserved.contains(&token) {
                break token;
            }
        };
        let id = format!("pf-paint-{}", self.entries.len() + 1);
        self.entries
            .insert(token, (id.clone(), def.replace("__PF_ID__", &id)));
        self.by_definition.insert(def, token);
        Ok(Some(token))
    }
    pub(super) fn reference(&self, color: [u8; 3]) -> Option<&str> {
        self.entries.get(&color).map(|(id, _)| id.as_str())
    }
    pub(super) fn definitions(&self) -> std::collections::BTreeMap<String, String> {
        self.entries.values().cloned().collect()
    }
    pub(super) fn rewrite_result(&self, result: &mut serde_json::Value) {
        for (collection, key) in [
            ("regions", "fill"),
            ("edges", "stroke"),
            ("outline_chains", "stroke"),
        ] {
            if let Some(items) = result
                .get_mut(collection)
                .and_then(serde_json::Value::as_array_mut)
            {
                for item in items {
                    let token = item
                        .get(key)
                        .and_then(|v| serde_json::from_value::<[u8; 3]>(v.clone()).ok());
                    if let Some(id) = token.and_then(|v| self.reference(v)) {
                        item[key] = serde_json::Value::Null;
                        item[format!("{key}_paint")] = serde_json::Value::String(id.to_owned());
                    }
                }
            }
        }
    }
}

fn rule(r: usvg::FillRule) -> Winding {
    match r {
        usvg::FillRule::NonZero => Winding::NonZero,
        usvg::FillRule::EvenOdd => Winding::EvenOdd,
    }
}
struct State<'a> {
    req: &'a SvgRequest,
    segments: usize,
    visits: usize,
    clip_ops: usize,
    registry: PaintRegistry,
    non_scaling: std::collections::BTreeSet<String>,
    seen_non_scaling: std::collections::BTreeSet<String>,
}
impl State<'_> {
    fn visit(&mut self, depth: usize) -> R<()> {
        self.visits += 1;
        if self.visits > MAX_VISITS || depth > 64 {
            return Err("normalized SVG expansion budget exceeded".into());
        }
        Ok(())
    }
    fn operand(
        &mut self,
        p: &sk::Path,
        m: Affine,
        winding: Winding,
        fill: [u8; 3],
    ) -> R<Option<Operand>> {
        let contours = contours(p, m, &mut self.segments)?;
        Ok((!contours.is_empty()).then_some(Operand {
            contours,
            winding,
            fill: Some(fill),
        }))
    }
    fn combine(&mut self, operation: Operation, a: Operand, b: Operand) -> R<Option<Operand>> {
        self.clip_ops += 1;
        if self.clip_ops > MAX_CLIP_OPS {
            return Err("SVG clipping operation budget exceeded".into());
        }
        let fill = a.fill;
        let cs: Vec<Contour> = match self.req.backend {
            Backend::Grid => {
                let r = boolean::execute(&boolean::BooleanRequest {
                    operation,
                    operands: vec![a, b],
                    grid_size: self.req.grid_size.unwrap_or(1e-6),
                    curve_tolerance: self.req.curve_tolerance,
                })
                .map_err(str::to_owned)?;
                r.regions
                    .into_iter()
                    .flat_map(|r| r.contours)
                    .map(|points| Contour::Polygon {
                        points: points
                            .into_iter()
                            .map(|p| [p[0] as f64 * r.grid_size, p[1] as f64 * r.grid_size])
                            .collect(),
                    })
                    .collect()
            }
            Backend::Curves => {
                let r = curves::execute(&curves::CurveRequest {
                    operation,
                    operands: vec![a, b],
                    epsilon: self.req.epsilon.ok_or("curve backend requires epsilon")?,
                })
                .map_err(str::to_owned)?;
                r.regions
                    .into_iter()
                    .flat_map(|r| r.contours)
                    .map(|segments| Contour::Cubic { segments })
                    .collect()
            }
        };
        Ok((!cs.is_empty()).then_some(Operand {
            contours: cs,
            winding: Winding::NonZero,
            fill,
        }))
    }
    fn clip(&mut self, c: &usvg::ClipPath, parent: Affine, depth: usize) -> R<Option<Operand>> {
        if depth > MAX_CLIP_DEPTH {
            return Err("SVG clip nesting budget exceeded".into());
        }
        let mut shapes = Vec::new();
        self.group(
            c.root(),
            parent * affine(c.transform()),
            depth + 1,
            true,
            &mut shapes,
        )?;
        let mut result = None;
        for s in shapes {
            result = match result {
                None => Some(s),
                Some(a) => self.combine(Operation::Union, a, s)?,
            };
        }
        if let Some(next) = c.clip_path() {
            result = match (result, self.clip(next, parent, depth + 1)?) {
                (Some(a), Some(b)) => self.combine(Operation::Intersection, a, b)?,
                _ => None,
            };
        }
        Ok(result)
    }
    fn push(&mut self, out: &mut Vec<Operand>, o: Option<Operand>) -> R<()> {
        if let Some(o) = o {
            if out.len() >= boolean::MAX_OPERANDS {
                return Err("SVG operand budget exceeded".into());
            }
            out.push(o);
        }
        Ok(())
    }
    fn paint(&mut self, p: &Paint, opacity: f32, m: Affine) -> R<Option<[u8; 3]>> {
        if self.req.retain_appearance {
            return Ok((opacity > 0.).then_some([0; 3]));
        }
        self.registry.color(p, opacity, m)
    }
    fn path(&mut self, p: &Path, m: Affine, clip: bool, out: &mut Vec<Operand>) -> R<()> {
        let non_scaling = self.non_scaling.contains(p.id());
        if non_scaling {
            self.seen_non_scaling.insert(p.id().to_owned());
        }
        if !p.is_visible() {
            return Ok(());
        }
        if clip {
            let winding = p.fill().map(|f| rule(f.rule())).unwrap_or(Winding::NonZero);
            let o = self.operand(p.data(), m, winding, [0; 3])?;
            return self.push(out, o);
        }
        let fill = if let Some(f) = p.fill() {
            if let Some(c) = self.paint(f.paint(), f.opacity().get(), m)? {
                self.operand(p.data(), m, rule(f.rule()), c)?
            } else {
                None
            }
        } else {
            None
        };
        let stroke = if let Some(s) = p.stroke() {
            if let Some(c) = self.paint(s.paint(), s.opacity().get(), m)? {
                let pen = s.to_tiny_skia();
                let transformed;
                let (source, stroke_matrix) = if non_scaling {
                    let [a, b, c, d, e, f] = m.as_coeffs().map(|v| v as f32);
                    transformed = p
                        .data()
                        .clone()
                        .transform(sk::Transform::from_row(a, b, c, d, e, f))
                        .ok_or("invalid non-scaling stroke transform")?;
                    (&transformed, Affine::IDENTITY)
                } else {
                    (p.data(), m)
                };
                let a = stroke_matrix.as_coeffs();
                let scale = (a[0].hypot(a[1]) + a[2].hypot(a[3])).max(1.);
                if !scale.is_finite() || scale > 1024. {
                    return Err("SVG stroke transform scale budget exceeded".into());
                }
                // Reject oversized dash expansion before the stroker allocates.
                let bounds = source.bounds();
                if let Some(dashes) = s.dasharray() {
                    let period: f64 = dashes.iter().map(|v| *v as f64).sum();
                    let perimeter = 2. * (bounds.width() as f64 + bounds.height() as f64);
                    if period <= 0.
                        || perimeter * source.len() as f64 / period * dashes.len() as f64 > 8192.
                    {
                        return Err("SVG dash expansion budget exceeded".into());
                    }
                }
                let dashed;
                let center = if let Some(dash) = pen.dash.as_ref() {
                    dashed = source
                        .dash(dash, scale as f32)
                        .ok_or("SVG dash expansion failed")?;
                    &dashed
                } else {
                    source
                };
                let outline = center
                    .stroke(&pen, scale as f32)
                    .ok_or("SVG stroke expansion failed")?;
                self.operand(&outline, stroke_matrix, Winding::NonZero, c)?
            } else {
                None
            }
        } else {
            None
        };
        let (a, b) = match p.paint_order() {
            PaintOrder::FillAndStroke => (fill, stroke),
            PaintOrder::StrokeAndFill => (stroke, fill),
        };
        self.push(out, a)?;
        self.push(out, b)
    }
    fn group(
        &mut self,
        g: &Group,
        parent: Affine,
        depth: usize,
        clip: bool,
        out: &mut Vec<Operand>,
    ) -> R<()> {
        self.visit(depth)?;
        if g.opacity().get() == 0. {
            return Ok(());
        }
        if !self.req.retain_appearance
            && (g.opacity().get() != 1.
                || g.blend_mode() != usvg::BlendMode::Normal
                || g.mask().is_some()
                || !g.filters().is_empty())
        {
            return Err("SVG group compositing, masks or filters cannot be represented by solid Boolean operands".into());
        }
        let m = parent * affine(g.transform());
        if m.as_coeffs()
            .iter()
            .any(|x| !x.is_finite() || x.abs() > 1e12)
        {
            return Err("SVG transform out of range".into());
        }
        let mut local = Vec::new();
        for n in g.children() {
            self.visit(depth + 1)?;
            match n {
                Node::Group(g) => self.group(g, m, depth + 1, clip, &mut local)?,
                Node::Path(p) => self.path(p, m, clip, &mut local)?,
                Node::Text(t) => self.group(t.flattened(), m, depth + 1, clip, &mut local)?,
                Node::Image(img) => {
                    if !self.req.retain_appearance || clip {
                        return Err("SVG image requires retained appearance mode".into());
                    }
                    if img.is_visible() {
                        let size = img.size();
                        let (w, h) = (size.width(), size.height());
                        if w > 8192. || h > 8192. || w * h > 16_777_216. {
                            return Err("SVG image pixel budget exceeded".into());
                        }
                        let rect =
                            sk::Rect::from_xywh(0., 0., w, h).ok_or("invalid image dimensions")?;
                        let path = sk::PathBuilder::from_rect(rect);
                        let o = self.operand(&path, m, Winding::NonZero, [0; 3])?;
                        self.push(&mut local, o)?;
                    }
                }
            }
        }
        if let Some(c) = g.clip_path() {
            if let Some(clip_operand) = self.clip(c, m, 0)? {
                for o in local {
                    let clipped = self.combine(Operation::Intersection, o, clip_operand.clone())?;
                    self.push(out, clipped)?;
                }
            }
        } else {
            for o in local {
                self.push(out, Some(o))?;
            }
        }
        Ok(())
    }
}
// Normalizers are intentionally permissive renderers. Reject known unsupported
// constructs and external references before normalization can discard them.
struct CssElement<'a, 'input>(roxmltree::Node<'a, 'input>);
impl simplecss::Element for CssElement<'_, '_> {
    fn parent_element(&self) -> Option<Self> {
        self.0.parent_element().map(Self)
    }
    fn prev_sibling_element(&self) -> Option<Self> {
        self.0.prev_sibling_element().map(Self)
    }
    fn has_local_name(&self, name: &str) -> bool {
        self.0.tag_name().name() == name
    }
    fn attribute_matches(&self, name: &str, operator: simplecss::AttributeOperator<'_>) -> bool {
        self.0.attribute(name).is_some_and(|v| operator.matches(v))
    }
    fn pseudo_class_matches(&self, class: simplecss::PseudoClass<'_>) -> bool {
        matches!(class, simplecss::PseudoClass::FirstChild)
            && self.0.prev_sibling_element().is_none()
    }
}
struct PreparedSvg {
    non_scaling: std::collections::BTreeSet<String>,
    source: Option<String>,
}
fn preflight(s: &str, has_fonts: bool, retained: bool) -> R<PreparedSvg> {
    let doc = Document::parse_with_options(
        s,
        ParsingOptions {
            allow_dtd: false,
            nodes_limit: MAX_NODES,
            ..Default::default()
        },
    )
    .map_err(|_| "invalid or oversized SVG XML")?;
    let root = doc.root_element();
    if root.tag_name().name() != "svg" || root.tag_name().namespace() != Some(NS) {
        return Err("document mode requires the SVG namespace".into());
    }
    let mut ids = std::collections::BTreeMap::new();
    for n in root.descendants().filter(|n| n.is_element()) {
        if let Some(id) = n.attribute("id") {
            if id.is_empty() || ids.insert(id, n).is_some() {
                return Err("empty or duplicate SVG ID".into());
            }
        }
    }
    fn urls(value: &str, ids: &std::collections::BTreeMap<&str, roxmltree::Node<'_, '_>>) -> R<()> {
        let lower = value.to_ascii_lowercase();
        let mut pos = 0;
        while let Some(i) = lower[pos..].find("url(") {
            let start = pos + i + 4;
            let end = lower[start..]
                .find(')')
                .map(|x| start + x)
                .ok_or("invalid SVG URL")?;
            let v = value[start..end].trim().trim_matches(['\'', '"']).trim();
            let id = v
                .strip_prefix('#')
                .ok_or("external SVG resource references are disabled")?;
            if !ids.contains_key(id) {
                return Err(format!("unresolved SVG resource: {id}"));
            }
            pos = end + 1;
        }
        Ok(())
    }
    let text_chars: usize = root
        .descendants()
        .filter(|n| n.is_text())
        .filter(|n| {
            n.ancestors()
                .any(|a| a.is_element() && a.tag_name().name() == "text")
        })
        .map(|n| n.text().unwrap_or("").chars().count())
        .sum();
    if text_chars > 1024 {
        return Err("SVG text length budget exceeded".into());
    }
    let mut stylesheet = simplecss::StyleSheet::new();
    let mut attribute_selectors = false;
    let mut css_bytes = 0usize;
    for n in root.descendants().filter(|n| n.has_tag_name("style")) {
        if n.attribute("type").is_some_and(|v| v != "text/css") {
            continue;
        }
        let text = n.text().unwrap_or("");
        css_bytes = css_bytes
            .checked_add(text.len())
            .ok_or("SVG stylesheet budget exceeded")?;
        if css_bytes > 262_144 {
            return Err("SVG stylesheet budget exceeded".into());
        }
        attribute_selectors |= text.contains('[');
        stylesheet.parse_more(text);
        if stylesheet.rules.len() > 1024
            || stylesheet
                .rules
                .iter()
                .map(|r| r.declarations.len())
                .sum::<usize>()
                > 4096
        {
            return Err("SVG stylesheet rule budget exceeded".into());
        }
    }
    let mut refs = 0usize;
    let mut non_scaling = std::collections::BTreeSet::new();
    let mut insertions = Vec::new();
    let mut generated_prefix = "pf-anonymous-stroke-".to_owned();
    while s.contains(&generated_prefix) {
        if generated_prefix.len() > 64 {
            return Err("SVG generated ID namespace budget exceeded".into());
        }
        generated_prefix.push('x');
    }
    let vector_rules: Vec<_> = stylesheet
        .rules
        .iter()
        .filter(|r| {
            r.declarations
                .iter()
                .any(|d| d.name.eq_ignore_ascii_case("vector-effect"))
        })
        .collect();
    for n in root.descendants().filter(|n| n.is_element()) {
        if n.ancestors().take(66).count() > 65 {
            return Err("SVG nesting budget exceeded".into());
        }
        if n.ancestors()
            .any(|a| a.is_element() && matches!(a.tag_name().name(), "metadata" | "title" | "desc"))
        {
            continue;
        }
        if n.tag_name().namespace() != Some(NS) {
            return Err("foreign SVG element unsupported".into());
        }
        let tag = n.tag_name().name();
        if matches!(tag, "text" | "tspan" | "textPath") && !has_fonts {
            return Err("SVG text requires explicitly supplied font data".into());
        }
        if !(retained
            && matches!(
                tag,
                "image"
                    | "feBlend"
                    | "feColorMatrix"
                    | "feComponentTransfer"
                    | "feFuncR"
                    | "feFuncG"
                    | "feFuncB"
                    | "feFuncA"
                    | "feComposite"
                    | "feConvolveMatrix"
                    | "feDiffuseLighting"
                    | "feDisplacementMap"
                    | "feDistantLight"
                    | "feDropShadow"
                    | "feFlood"
                    | "feGaussianBlur"
                    | "feImage"
                    | "feMerge"
                    | "feMergeNode"
                    | "feMorphology"
                    | "feOffset"
                    | "fePointLight"
                    | "feSpecularLighting"
                    | "feSpotLight"
                    | "feTile"
                    | "feTurbulence"
            ))
            && !matches!(
                tag,
                "svg"
                    | "g"
                    | "a"
                    | "switch"
                    | "defs"
                    | "symbol"
                    | "use"
                    | "style"
                    | "path"
                    | "rect"
                    | "circle"
                    | "ellipse"
                    | "line"
                    | "polygon"
                    | "polyline"
                    | "clipPath"
                    | "marker"
                    | "linearGradient"
                    | "radialGradient"
                    | "stop"
                    | "pattern"
                    | "mask"
                    | "filter"
                    | "text"
                    | "tspan"
                    | "textPath"
            )
        {
            return Err(format!("unsupported SVG document element: {tag}"));
        }
        let mut effect = n.attribute("vector-effect");
        let mut important = false;
        for rule in &vector_rules {
            if rule.selector.matches(&CssElement(n)) {
                for d in &rule.declarations {
                    if d.name.eq_ignore_ascii_case("vector-effect") && (!important || d.important) {
                        effect = Some(d.value);
                        important = d.important;
                    }
                }
            }
        }
        if let Some(style) = n.attribute("style") {
            for d in simplecss::DeclarationTokenizer::from(style) {
                if d.name.eq_ignore_ascii_case("vector-effect") && (!important || d.important) {
                    effect = Some(d.value);
                    important = d.important;
                }
            }
        }
        if let Some(effect) = effect.map(str::trim) {
            if effect == "non-scaling-stroke" {
                if !matches!(
                    tag,
                    "path" | "rect" | "circle" | "ellipse" | "line" | "polygon" | "polyline"
                ) {
                    return Err("non-scaling stroke requires a direct shape".into());
                }
                let id = if let Some(id) = n.attribute("id") {
                    id.to_owned()
                } else {
                    if attribute_selectors {
                        return Err("non-scaling stroke requires explicit ID when stylesheet contains attribute selectors".into());
                    }
                    let id = format!("{generated_prefix}{}", insertions.len());
                    let start = n.range().start + 1;
                    let pos = start
                        + s[start..]
                            .find(|c: char| c.is_ascii_whitespace() || c == '/' || c == '>')
                            .ok_or("invalid SVG tag")?;
                    insertions.push((pos, format!(" id=\"{id}\"")));
                    id
                };
                if n.ancestors().any(|a| {
                    a.is_element()
                        && matches!(
                            a.tag_name().name(),
                            "defs" | "symbol" | "marker" | "clipPath" | "mask" | "pattern"
                        )
                }) {
                    return Err(
                        "non-scaling strokes in referenced definitions are not supported".into(),
                    );
                }
                if n.attributes().any(|a| a.name().starts_with("marker")) {
                    return Err("non-scaling stroke with markers is not supported".into());
                }
                non_scaling.insert(id);
            } else if !matches!(effect, "none" | "initial" | "unset") {
                return Err("unsupported SVG vector effect".into());
            }
        }
        if matches!(tag, "use" | "marker") {
            refs += 1;
            if refs > 64 {
                return Err("SVG reference budget exceeded".into());
            }
        }
        if tag == "style" {
            let css_text = n.text().unwrap_or("");
            urls(css_text, &ids)?;
            let css = css_text.to_ascii_lowercase();
            if css.contains('@')
                || css.contains('\\')
                || css.contains("animation")
                || css.contains("transition")
                || css.contains("transform:")
                || css.contains("transform-origin")
                || css.contains("clip-path:") && css.contains("path(")
            {
                return Err("unsupported SVG stylesheet feature".into());
            }
        }
        for a in n.attributes() {
            urls(a.value(), &ids)?;
            let embedded = retained
                && matches!(tag, "image" | "feImage")
                && a.name() == "href"
                && a.value().starts_with("data:");
            if embedded {
                validate_image_data(a.value())?;
            }
            if matches!(a.name(), "href" | "src")
                && tag != "a"
                && !embedded
                && !a.value().starts_with('#')
            {
                return Err("external SVG references are disabled".into());
            }
            if a.name() == "href"
                && tag != "a"
                && !embedded
                && !ids.contains_key(a.value().trim_start_matches('#'))
            {
                return Err("unresolved SVG href".into());
            }
            if a.name().starts_with("on")
                || matches!(
                    a.name(),
                    "pathLength" | "transform-origin" | "transform-box" | "requiredExtensions"
                )
            {
                return Err(format!("unsupported SVG attribute: {}", a.name()));
            }
            if a.name() == "style" {
                let css = a.value().to_ascii_lowercase();
                if css.contains('\\')
                    || css.contains("animation")
                    || css.contains("transition")
                    || css.contains("transform:")
                    || css.contains("transform-origin")
                {
                    return Err("unsupported SVG inline style feature".into());
                }
            }
            if a.name() == "d" {
                for (i, v) in svgtypes::PathParser::from(a.value()).enumerate() {
                    if i >= MAX_SEGMENTS {
                        return Err("SVG path command budget exceeded".into());
                    }
                    v.map_err(|_| "invalid SVG path data")?;
                }
            }
        }
    }
    // Bound recursive <use> expansion, including branching reference graphs.
    fn expand(
        n: roxmltree::Node<'_, '_>,
        ids: &std::collections::BTreeMap<&str, roxmltree::Node<'_, '_>>,
        stack: &mut Vec<String>,
        budget: &mut usize,
        depth: usize,
    ) -> R<()> {
        if depth > 64 {
            return Err("SVG reference depth exceeded".into());
        }
        *budget += 1;
        if *budget > MAX_VISITS {
            return Err("SVG reference expansion budget exceeded".into());
        }
        if n.tag_name().name() == "use" {
            let href = n
                .attribute("href")
                .or_else(|| n.attribute(("http://www.w3.org/1999/xlink", "href")))
                .ok_or("SVG use missing href")?;
            let id = href
                .strip_prefix('#')
                .ok_or("external SVG references are disabled")?;
            if stack.iter().any(|v| v == id) {
                return Err("cyclic SVG use reference".into());
            }
            let target = *ids.get(id).ok_or("unresolved SVG use reference")?;
            stack.push(id.to_owned());
            expand(target, ids, stack, budget, depth + 1)?;
            stack.pop();
        }
        for c in n.children().filter(|v| v.is_element()) {
            expand(c, ids, stack, budget, depth + 1)?;
        }
        Ok(())
    }
    expand(root, &ids, &mut Vec::new(), &mut 0, 0)?;
    if !non_scaling.is_empty() && refs > 0 {
        return Err("non-scaling strokes cannot be combined with use/marker expansion yet".into());
    }
    let source = if insertions.is_empty() {
        None
    } else {
        let mut source = s.to_owned();
        for (pos, value) in insertions.into_iter().rev() {
            source.insert_str(pos, &value);
        }
        Some(source)
    };
    Ok(PreparedSvg {
        non_scaling,
        source,
    })
}
fn validate_image_data(href: &str) -> R<()> {
    use base64::Engine;
    let (header, body) = href.split_once(',').ok_or("invalid embedded image URI")?;
    let mime = header
        .strip_prefix("data:")
        .and_then(|h| h.strip_suffix(";base64"))
        .ok_or("embedded images require base64 data URI")?;
    if !matches!(
        mime,
        "image/png" | "image/jpeg" | "image/jpg" | "image/gif" | "image/webp" | "image/svg+xml"
    ) {
        return Err("unsupported embedded image MIME type".into());
    }
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(body.trim())
        .map_err(|_| "invalid embedded image base64")?;
    if bytes.len() > 1_048_576 {
        return Err("embedded image byte budget exceeded".into());
    }
    if mime == "image/svg+xml" {
        let src = std::str::from_utf8(&bytes).map_err(|_| "embedded SVG must be UTF-8")?;
        // One level only: nested image resources and live text are forbidden.
        if !preflight(src, false, false)?.non_scaling.is_empty() {
            return Err("embedded SVG non-scaling stroke is unsupported".into());
        }
    } else {
        let kind = imagesize::image_type(&bytes).map_err(|_| "invalid embedded raster image")?;
        if !matches!(
            (mime, kind),
            ("image/png", imagesize::ImageType::Png)
                | ("image/jpeg" | "image/jpg", imagesize::ImageType::Jpeg)
                | ("image/gif", imagesize::ImageType::Gif)
                | ("image/webp", imagesize::ImageType::Webp)
        ) {
            return Err("embedded image MIME does not match its bytes".into());
        }
        let size = imagesize::blob_size(&bytes).map_err(|_| "invalid embedded raster image")?;
        if size.width == 0
            || size.height == 0
            || size.width > 8192
            || size.height > 8192
            || size.width.saturating_mul(size.height) > 16_777_216
        {
            return Err("embedded image pixel budget exceeded".into());
        }
    }
    Ok(())
}
pub(super) struct ImportedDocument {
    pub operands: Vec<Operand>,
    pub paints: PaintRegistry,
    pub retained: Option<RetainedDocument>,
}
pub(super) struct RetainedDocument {
    pub svg: String,
    pub width: f32,
    pub height: f32,
}
pub(super) fn import_document(req: &SvgRequest) -> R<ImportedDocument> {
    if req.svg.len() > boolean::MAX_JSON_BYTES {
        return Err("SVG input too large".into());
    }
    let prepared = preflight(
        &req.svg,
        !req.fonts_base64.is_empty(),
        req.retain_appearance,
    )?;
    let mut options = usvg::Options {
        image_href_resolver: usvg::ImageHrefResolver {
            resolve_data: if req.retain_appearance {
                usvg::ImageHrefResolver::default_data_resolver()
            } else {
                Box::new(|_, _, _| None)
            },
            resolve_string: Box::new(|_, _| None),
        },
        ..Default::default()
    };
    if req.fonts_base64.len() > 8 {
        return Err("SVG font count budget exceeded".into());
    }
    let mut font_bytes = 0usize;
    for data in &req.fonts_base64 {
        use base64::Engine;
        if data.len() > boolean::MAX_JSON_BYTES {
            return Err("SVG font size budget exceeded".into());
        }
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(data)
            .map_err(|_| "invalid base64 SVG font")?;
        font_bytes = font_bytes
            .checked_add(bytes.len())
            .ok_or("SVG font size budget exceeded")?;
        if font_bytes > boolean::MAX_JSON_BYTES {
            return Err("SVG font size budget exceeded".into());
        }
        let db = options.fontdb_mut();
        let before = db.len();
        db.load_font_data(bytes);
        if db.len() == before {
            return Err("invalid or unsupported SVG font".into());
        }
    }
    if !req.fonts_base64.is_empty() {
        let family = if let Some(name) = &req.default_font_family {
            name.clone()
        } else {
            options
                .fontdb
                .faces()
                .next()
                .and_then(|f| f.families.first())
                .map(|f| f.0.clone())
                .ok_or("SVG font missing family")?
        };
        if !options
            .fontdb
            .faces()
            .any(|f| f.families.iter().any(|v| v.0 == family))
        {
            return Err("SVG default font family was not supplied".into());
        }
        options.font_family = family.clone();
        let db = options.fontdb_mut();
        db.set_serif_family(family.clone());
        db.set_sans_serif_family(family.clone());
        db.set_monospace_family(family.clone());
        db.set_cursive_family(family.clone());
        db.set_fantasy_family(family);
    }
    let missing = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
    let select = usvg::FontResolver::default_font_selector();
    let missing_select = missing.clone();
    options.font_resolver.select_font = Box::new(move |font, db| {
        let result = select(font, db);
        if result.is_none() {
            missing_select.store(true, std::sync::atomic::Ordering::Relaxed);
        }
        result
    });
    let fallback = usvg::FontResolver::default_fallback_selector();
    let missing_fallback = missing.clone();
    options.font_resolver.select_fallback = Box::new(move |c, exclude, db| {
        let result = fallback(c, exclude, db);
        if result.is_none() {
            missing_fallback.store(true, std::sync::atomic::Ordering::Relaxed);
        }
        result
    });
    let tree = usvg::Tree::from_str(prepared.source.as_deref().unwrap_or(&req.svg), &options)
        .map_err(|e| e.to_string())?;
    if missing.load(std::sync::atomic::Ordering::Relaxed) {
        return Err("SVG font or glyph could not be resolved from supplied fonts".into());
    }
    let mut registry = PaintRegistry::default();
    if !req.retain_appearance {
        registry.collect(tree.root(), &mut 0, 0)?;
    }
    let mut state = State {
        req,
        segments: 0,
        visits: 0,
        clip_ops: 0,
        registry,
        non_scaling: prepared.non_scaling,
        seen_non_scaling: Default::default(),
    };
    let mut out = Vec::new();
    state.group(tree.root(), Affine::IDENTITY, 0, false, &mut out)?;
    if state.seen_non_scaling != state.non_scaling {
        return Err("non-scaling stroke identity lost during SVG normalization".into());
    }
    let retained = if req.retain_appearance {
        let mut svg = tree.to_string(&usvg::WriteOptions {
            id_prefix: Some("pf-src-".into()),
            ..Default::default()
        });
        if !state.non_scaling.is_empty() {
            let doc = Document::parse(&svg).map_err(|_| "invalid normalized SVG")?;
            let mut positions = Vec::new();
            for n in doc
                .descendants()
                .filter(|n| n.is_element() && n.tag_name().name() == "path")
            {
                if n.attribute("id")
                    .and_then(|id| id.strip_prefix("pf-src-"))
                    .is_some_and(|id| state.non_scaling.contains(id))
                {
                    positions.push(n.range().start + 5);
                }
            }
            if positions.len() != state.non_scaling.len() {
                return Err("non-scaling stroke identity lost during SVG serialization".into());
            }
            drop(doc);
            for pos in positions.into_iter().rev() {
                svg.insert_str(pos, " vector-effect=\"non-scaling-stroke\"");
            }
        }
        if svg.len() > 8 * boolean::MAX_JSON_BYTES {
            return Err("normalized SVG output budget exceeded".into());
        }
        Some(RetainedDocument {
            svg,
            width: tree.size().width(),
            height: tree.size().height(),
        })
    } else {
        None
    };
    Ok(ImportedDocument {
        operands: out,
        paints: state.registry,
        retained,
    })
}
