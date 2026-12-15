use pathfinder_research::svg;
use serde_json::{json, Value};
fn request(s: &str, backend: &str, operation: &str) -> Value {
    let mut v = json!({"svg":s,"backend":backend,"operation":operation,"document":true});
    if backend == "grid" {
        v["curve_tolerance"] = json!(0.001);
    } else {
        v["epsilon"] = json!(1e-6);
    }
    v
}
fn run(s: &str, backend: &str, operation: &str) -> Value {
    serde_json::from_str(&svg::execute_json(&request(s, backend, operation).to_string()).unwrap())
        .unwrap()
}
fn area(v: &Value) -> f64 {
    v["result"]["regions"]
        .as_array()
        .unwrap()
        .iter()
        .map(|r| r["area2_grid"].as_str().unwrap().parse::<f64>().unwrap() * 1e-12 / 2.)
        .sum()
}
#[test]
fn css_use_and_viewport() {
    let s = r##"<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" viewBox="0 0 100 50"><style>.red {fill: red} .hide {display:none}</style><defs><rect id="a" width="10" height="10"/></defs><use href="#a" class="red" x="5"/><rect class="red" x="10" width="10" height="10"/><rect class="hide" width="100" height="100"/></svg>"##;
    let v = run(s, "grid", "union");
    assert!((area(&v) - 600.).abs() < 1e-5, "{v}");
    assert_eq!(v["result"]["regions"][0]["fill"], json!([255, 0, 0]));
}
#[test]
fn clipping_transforms_and_multiple_children() {
    let s = r##"<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><defs><clipPath id="c"><rect width="4" height="10"/><rect x="6" width="4" height="10"/></clipPath></defs><g transform="translate(20 10)" clip-path="url(#c)"><rect width="10" height="10"/></g><rect x="21" y="10" width="1" height="1"/></svg>"##;
    let v = run(s, "grid", "union");
    assert!((area(&v) - 80.).abs() < 1e-5, "{v}");
    assert_eq!(v["result"]["regions"].as_array().unwrap().len(), 2);
}
#[test]
fn stroke_and_dash() {
    let s = r##"<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><path d="M10 10H30" fill="none" stroke="red" stroke-width="4" stroke-dasharray="5 5" stroke-linecap="butt"/><rect x="10" y="9" width="1" height="1" fill="red"/></svg>"##;
    let v = run(s, "grid", "union");
    assert!((area(&v) - 40.).abs() < 0.01, "{v}");
}
#[test]
fn rejects_lossy_appearance_and_references() {
    for s in [
        r##"<svg xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="g"><stop stop-color="red" stop-opacity=".5"/><stop offset="1" stop-color="blue"/></linearGradient></defs><rect width="10" height="10" fill="url(#g)"/><rect width="1" height="1"/></svg>"##,
        r##"<svg xmlns="http://www.w3.org/2000/svg"><use href="#a" id="a"/></svg>"##,
        r##"<svg xmlns="http://www.w3.org/2000/svg"><use href="https://example.com/a.svg#b"/></svg>"##,
        r##"<svg xmlns="http://www.w3.org/2000/svg"><g opacity=".5"><rect width="10" height="10"/></g><rect width="1" height="1"/></svg>"##,
        r##"<svg xmlns="http://www.w3.org/2000/svg"><text>no fonts</text><rect width="1" height="1"/></svg>"##,
    ] {
        assert!(
            svg::execute_json(&request(s, "grid", "union").to_string()).is_err(),
            "{s}"
        );
    }
}

#[test]
fn gradient_paint_reconstruction_and_collision() {
    let s = r##"<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><defs><linearGradient id="g"><stop stop-color="red"/><stop offset="1" stop-color="blue"/></linearGradient></defs><rect width="10" height="10" fill="#000001"/><rect x="20" width="10" height="10" fill="url(#g)"/></svg>"##;
    for backend in ["grid", "curves"] {
        let v = run(s, backend, "divide");
        let regions = v["result"]["regions"].as_array().unwrap();
        assert_eq!(regions.len(), 2, "{v}");
        assert!(regions.iter().any(|r| r["fill"] == json!([0, 0, 1])), "{v}");
        let region = regions
            .iter()
            .find(|r| r["fill_paint"].is_string())
            .unwrap();
        assert!(region["fill"].is_null());
        let id = region["fill_paint"].as_str().unwrap();
        let def = v["paint_definitions"][id].as_str().unwrap();
        assert!(def.contains("gradientUnits=\"userSpaceOnUse\""), "{def}");
        assert!(def.contains("matrix(10 0 0 10 20 0)"), "{def}");
        assert!(v["svg"].as_str().unwrap().contains(&format!("url(#{id})")));
    }
}

#[test]
fn radial_gradient_and_paint_order() {
    let s = r##"<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><defs><radialGradient id="g"><stop stop-color="white"/><stop offset="1" stop-color="black"/></radialGradient></defs><g transform="translate(10 5)"><rect width="10" height="10" fill="url(#g)"/><rect x="4" width="3" height="10" fill="red"/></g></svg>"##;
    let v = run(s, "grid", "difference");
    assert!((area(&v) - 70.).abs() < 1e-5, "{v}");
    assert!(v["svg"].as_str().unwrap().contains("<radialGradient"));
    assert!(v["result"]["regions"]
        .as_array()
        .unwrap()
        .iter()
        .all(|r| r["fill_paint"].is_string()));
}

#[test]
fn invalid_font_payload_rejected() {
    let s = r##"<svg xmlns="http://www.w3.org/2000/svg"><text x="10" y="20">A</text><rect width="5" height="5"/></svg>"##;
    let mut v = request(s, "grid", "union");
    v["fonts_base64"] = json!(["not-base64"]);
    assert!(svg::execute_json(&v.to_string()).is_err());
    v["fonts_base64"] = json!(["AA=="]);
    assert!(svg::execute_json(&v.to_string()).is_err());
}

// Optional deterministic local/CI fixture: no system font discovery in the library.
#[test]
fn explicit_font_outline_when_fixture_supplied() {
    use base64::Engine;
    let Some(path) = std::env::var_os("PATHFINDER_TEST_FONT") else {
        return;
    };
    let bytes = std::fs::read(path).unwrap();
    let s = r##"<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><text x="10" y="40" font-size="30">A</text><rect x="65" y="65" width="5" height="5"/></svg>"##;
    let mut v = request(s, "grid", "divide");
    v["fonts_base64"] = json!([base64::engine::general_purpose::STANDARD.encode(bytes)]);
    let out: Value = serde_json::from_str(&svg::execute_json(&v.to_string()).unwrap()).unwrap();
    assert!(area(&out) > 25., "{out}");
    assert!(!out["svg"].as_str().unwrap().contains("<text"));
}

#[test]
fn unresolved_and_external_paint_urls_are_rejected() {
    for svg in [
        r##"<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10" fill="url(#missing)"/><rect width="5" height="5"/></svg>"##,
        r##"<svg xmlns="http://www.w3.org/2000/svg"><style>rect {fill:url(https://example.com/g.svg#g)}</style><rect width="10" height="10"/><rect width="5" height="5"/></svg>"##,
        r##"<svg xmlns="http://www.w3.org/2000/svg"><defs><rect id="a" width="10" height="10"/><rect id="a" width="10" height="10"/></defs><use href="#a"/><rect width="5" height="5"/></svg>"##,
    ] {
        assert!(svg::execute_json(&request(svg, "grid", "union").to_string()).is_err());
    }
}

#[test]
fn nested_viewport_and_physical_units() {
    let s = r##"<svg xmlns="http://www.w3.org/2000/svg" width="1in" height="1in"><svg x="10" y="10" width="40" height="20" viewBox="0 0 20 10"><rect width="10" height="10"/><rect x="5" width="10" height="10"/></svg></svg>"##;
    let v = run(s, "grid", "union");
    assert!((area(&v) - 600.).abs() < 1e-5, "{v}");
}
