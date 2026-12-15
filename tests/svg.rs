use pathfinder_research::{boolean::Contour, svg};
use serde_json::json;
fn run(s: &str, backend: &str, operation: &str) -> serde_json::Value {
    let mut req = json!({"svg":s,"backend":backend,"operation":operation});
    if backend == "curves" {
        req["epsilon"] = json!(1e-6);
    } else {
        req["curve_tolerance"] = json!(0.001);
    }
    serde_json::from_str(&svg::execute_json(&req.to_string()).unwrap()).unwrap()
}
#[test]
fn transformed_rect_union() {
    let s = r##"<svg xmlns="http://www.w3.org/2000/svg"><g transform="translate(10 20)" fill="#ff0000"><rect width="10" height="10"/><rect x="5" width="10" height="10"/></g></svg>"##;
    let v = run(s, "grid", "union");
    assert_eq!(v["result"]["regions"].as_array().unwrap().len(), 1);
    let area = v["result"]["regions"][0]["area2_grid"]
        .as_str()
        .unwrap()
        .parse::<f64>()
        .unwrap()
        * 1e-12
        / 2.;
    assert!((area - 150.).abs() < 1e-6);
    assert!(v["svg"]
        .as_str()
        .unwrap()
        .contains("viewBox=\"10 20 15 10\""));
}
#[test]
fn hole_winding_and_open_fill_closure() {
    let s = r#"<svg><path fill-rule="evenodd" d="M0 0H20V20H0Z M5 5H15V15H5Z"/><polygon points="1,1 2,1 2,2 1,2"/></svg>"#;
    let v = run(s, "grid", "union");
    assert_eq!(
        v["result"]["regions"][0]["contours"]
            .as_array()
            .unwrap()
            .len(),
        2
    );
    let s = r#"<svg><path d="m0 0 10 0 0 10 -10 0"/><rect x="5" width="10" height="10"/></svg>"#;
    assert_eq!(
        run(s, "grid", "intersection")["result"]["regions"]
            .as_array()
            .unwrap()
            .len(),
        1
    );
}
#[test]
fn curved_shapes_and_commands() {
    let s = r#"<svg><circle cx="5" cy="5" r="5"/><rect x="3" y="1" width="8" height="8" rx="2"/></svg>"#;
    let v = run(s, "curves", "union");
    assert!(v["svg"].as_str().unwrap().contains('C'));
    assert_eq!(v["result"]["geometry"], "curve-preserving-experimental");
    let s = r#"<svg><path d="M0 0 Q5 10 10 0 T20 0 C21 1 23 1 24 0 S27 -1 28 0 A5 5 0 0 1 30 10 Z"/></svg>"#;
    let operands = svg::import(s).unwrap();
    assert!(matches!(operands[0].contours[0], Contour::Cubic { .. }));
}
#[test]
fn refuses_unsupported_and_invalid() {
    for s in [
        r#"<svg><path d="M0 0L3 bad"/></svg>"#,
        r#"<svg><rect width="1" height="1" fill="url(#paint)"/></svg>"#,
        r#"<svg><rect width="1" height="1" stroke="red"/></svg>"#,
        r##"<svg><use href="#x"/></svg>"##,
        r#"<svg><g clip-path="url(#x)"/></svg>"#,
        r#"<svg><style>rect {fill:red}</style></svg>"#,
        r#"<svg><rect width="1" height="1" transform="scale(1e30)"/></svg>"#,
        r#"<!DOCTYPE svg [<!ENTITY x "test">]><svg/>"#,
    ] {
        assert!(svg::import(s).is_err(), "{s}");
    }
}
#[test]
fn outline_svg_and_empty() {
    let s = r#"<svg><rect width="10" height="10"/><rect x="20" width="10" height="10"/></svg>"#;
    assert!(run(s, "grid", "intersection")["result"]["regions"]
        .as_array()
        .unwrap()
        .is_empty());
    let v = run(s, "grid", "outline");
    assert!(v["svg"].as_str().unwrap().contains("stroke-width=\"1\""));
}
