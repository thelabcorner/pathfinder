use kurbo::{BezPath, Shape};
use pathfinder_research::{
    algebraic,
    boolean::{self, BooleanRequest, Contour, Operand, Operation, SliceRequest, Winding},
    geometry::{self, IsolationRequest, StrokeRequest},
    Cubic,
};
fn line(a: [f64; 2], b: [f64; 2]) -> Cubic {
    [a, a, b, b]
}
fn square() -> Operand {
    Operand {
        contours: vec![Contour::Polygon {
            points: vec![[0., 0.], [100., 0.], [100., 100.], [0., 100.]],
        }],
        winding: Winding::NonZero,
        fill: Some([25, 100, 230]),
    }
}
fn slice(points: Vec<[f64; 2]>) -> boolean::SliceResult {
    boolean::slice(&SliceRequest {
        subject: square(),
        cutters: vec![Contour::Polygon { points }],
        grid_size: 1. / 16384.,
        curve_tolerance: None,
    })
    .unwrap()
}
#[test]
fn open_centerline() {
    let r = slice(vec![[-20., 50.], [50., 80.], [120., 50.]]);
    assert_eq!(r.regions.len(), 2);
    assert_eq!(r.before_area2_grid, r.after_area2_grid);
    // Previously measured Illustrator fixture: split vertices on rectangle edges.
    let area: Vec<_> = r
        .regions
        .iter()
        .map(|r| r.area2_grid.parse::<i128>().unwrap() as f64 * grid_unit().powi(2) / 2.)
        .collect();
    assert!(area.iter().any(|a| (a - 6928.57055664062).abs() < 0.004));
    assert!(area.iter().any(|a| (a - 3071.42944335938).abs() < 0.004));
}
fn grid_unit() -> f64 {
    1. / 16384.
}
#[test]
fn finite_cutter_no_infinite_extension() {
    assert_eq!(slice(vec![[20., 50.], [80., 50.]]).regions.len(), 1);
    assert_eq!(slice(vec![[-20., 50.], [40., 50.]]).regions.len(), 1);
    assert_eq!(slice(vec![[-20., 120.], [120., 120.]]).regions.len(), 1);
    let mut subject = square();
    subject.winding = Winding::EvenOdd;
    subject.contours.push(Contour::Polygon {
        points: vec![[25., 25.], [75., 25.], [75., 75.], [25., 75.]],
    });
    let result = boolean::slice(&SliceRequest {
        subject,
        cutters: vec![Contour::Polygon {
            points: vec![[-10., 50.], [110., 50.]],
        }],
        grid_size: 1.,
        curve_tolerance: None,
    })
    .unwrap();
    assert_eq!(result.regions.len(), 2);
    assert_eq!(result.before_area2_grid, "15000");
    assert_eq!(result.after_area2_grid, "15000");
}
fn area(contours: &[Vec<Cubic>]) -> f64 {
    let mut total = 0.;
    for ring in contours {
        let mut p = BezPath::new();
        p.move_to((ring[0][0][0], ring[0][0][1]));
        for c in ring {
            p.curve_to((c[1][0], c[1][1]), (c[2][0], c[2][1]), (c[3][0], c[3][1]));
        }
        p.close_path();
        total += p.area();
    }
    total.abs()
}
#[test]
fn stroke_cap_areas_and_dash_budget() {
    for (cap, expected) in [
        ("butt", 1000.),
        ("square", 1100.),
        ("round", 1000. + 25. * std::f64::consts::PI),
    ] {
        let r:StrokeRequest=serde_json::from_value(serde_json::json!({"paths":[{"segments":[line([0.,0.],[100.,0.])],"closed":false}],"width":10,"tolerance":0.0001,"cap":cap})).unwrap();
        let result = geometry::expand_stroke(&r).unwrap();
        // Upstream round-cap arc tolerance is separate from offset-fit tolerance.
        assert!((area(&result.contours) - expected).abs() < 0.03, "{cap}");
    }
    let mut r:StrokeRequest=serde_json::from_value(serde_json::json!({"paths":[{"segments":[line([0.,0.],[100.,0.])],"closed":false}],"width":10,"tolerance":0.001,"dash_pattern":[10,10]})).unwrap();
    let result = geometry::expand_stroke(&r).unwrap();
    assert_eq!(result.contours.len(), 5);
    assert!((area(&result.contours) - 500.).abs() < 0.01);
    r.dash_pattern = vec![0.00001, 0.00001];
    assert!(geometry::expand_stroke(&r).is_err());
}
#[test]
fn closed_stroke_hole() {
    let pts = [[0., 0.], [100., 0.], [100., 100.], [0., 100.], [0., 0.]];
    let segments: Vec<_> = pts.windows(2).map(|p| line(p[0], p[1])).collect();
    let r:StrokeRequest=serde_json::from_value(serde_json::json!({"paths":[{"segments":segments,"closed":true}],"width":10,"tolerance":0.001,"join":"miter","normalize":true})).unwrap();
    let result = geometry::expand_stroke(&r).unwrap();
    assert_eq!(result.contours.len(), 2);
    assert!(result.normalized);
    assert!(
        (area(&result.contours) - 4000.).abs() < 0.001,
        "raw area: {}",
        area(&result.contours)
    );
}
#[test]
fn exact_projection_transverse_and_disjoint() {
    let r = IsolationRequest {
        a: [[0, 0], [0, 100], [100, 100], [100, 0]],
        b: [[50, -10], [50, -10], [50, 100], [50, 100]],
        depth: 20,
    };
    let h = geometry::isolate(&r).unwrap();
    assert_eq!(h.classification, "candidate-cover");
    let p = algebraic::project(&r).unwrap();
    assert_eq!(p.classification, "algebraic-projection-candidates");
    assert_eq!(p.a_roots.iter().map(|x| x.distinct_roots).sum::<u32>(), 1);
    assert_eq!(p.a_roots[0].hi, 1 << 19);
    assert_eq!(p.candidate_pairs.len(), 1);
    let mut d = r.clone();
    d.b = [[200, -10], [200, -10], [200, 100], [200, 100]];
    assert_eq!(
        geometry::isolate(&d).unwrap().classification,
        "certified-disjoint"
    );
    assert_eq!(
        algebraic::project(&d).unwrap().classification,
        "certified-disjoint"
    );
}
#[test]
fn exact_projection_tangent_endpoint_and_common_component() {
    let r = IsolationRequest {
        a: [[0, 0], [0, 100], [100, 100], [100, 0]],
        b: [[-10, 75], [-10, 75], [110, 75], [110, 75]],
        depth: 20,
    };
    let p = algebraic::project(&r).unwrap();
    assert_eq!(p.a_roots.len(), 1);
    assert_eq!(p.a_roots[0].hi, 1 << 19);
    assert_eq!(p.candidate_pairs.len(), 1);
    let mut e = r.clone();
    e.b = [[-10, 0], [-10, 0], [110, 0], [110, 0]];
    let p = algebraic::project(&e).unwrap();
    assert_eq!(p.a_roots.len(), 2);
    assert_eq!(p.a_roots[0].hi, 0);
    assert_eq!(p.a_roots[1].hi, 1 << 20);
    e.b = e.a;
    assert_eq!(
        geometry::isolate(&e).unwrap().classification,
        "identical-parameterization"
    );
    assert_eq!(
        algebraic::project(&e).unwrap().classification,
        "unresolved-common-component-or-degeneracy"
    );
}
#[test]
fn outline_chains_preserve_atomic_edges() {
    let mut b = square();
    b.fill = Some([220, 30, 50]);
    b.contours = vec![Contour::Polygon {
        points: vec![[50., 25.], [150., 25.], [150., 125.], [50., 125.]],
    }];
    let r = boolean::execute(&BooleanRequest {
        operation: Operation::Outline,
        operands: vec![square(), b],
        grid_size: 1.,
        curve_tolerance: None,
    })
    .unwrap();
    assert_eq!(r.outline_chains.len(), 4);
    let mut a: Vec<_> = r
        .edges
        .iter()
        .map(|e| {
            let mut p = [e.start, e.end];
            p.sort();
            (p, e.stroke)
        })
        .collect();
    let mut b: Vec<_> = r
        .outline_chains
        .iter()
        .flat_map(|c| {
            c.points.windows(2).map(|p| {
                let mut p = [p[0], p[1]];
                p.sort();
                (p, c.stroke)
            })
        })
        .collect();
    a.sort();
    b.sort();
    assert_eq!(a, b);
}
