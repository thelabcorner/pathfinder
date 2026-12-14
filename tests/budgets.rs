use pathfinder_research::{
    boolean::{self, BooleanRequest, Contour, Operand, Operation, Winding},
    curves::{self, CurveRequest},
};
fn rectangle(x: f64, y: f64, w: f64, h: f64) -> Operand {
    Operand {
        contours: vec![Contour::Polygon {
            points: vec![[x, y], [x + w, y], [x + w, y + h], [x, y + h]],
        }],
        winding: Winding::NonZero,
        fill: Some([1, 2, 3]),
    }
}
#[test]
fn dense_intersection_budget_refuses_before_overlay() {
    let points: Vec<_> = (0..900)
        .map(|i| {
            let x = if i % 2 == 0 { -100. } else { 100. };
            let y = (i / 2) as f64 * 0.01 + 1.;
            [x, if i % 2 == 0 { y } else { -y }]
        })
        .collect();
    let a = Operand {
        contours: vec![Contour::Polygon { points }],
        winding: Winding::EvenOdd,
        fill: Some([1, 2, 3]),
    };
    let b = rectangle(-1., -1., 2., 2.);
    let r = BooleanRequest {
        operation: Operation::Union,
        operands: vec![a, b],
        grid_size: 1e-6,
        curve_tolerance: None,
    };
    assert_eq!(
        boolean::execute(&r).unwrap_err(),
        "intersection candidate budget exceeded"
    );
}
#[test]
fn local_area_at_large_origin() {
    let a = rectangle(900000., 900000., 0.125, 0.125);
    let b = rectangle(900001., 900001., 0.125, 0.125);
    let r = curves::execute(&CurveRequest {
        operation: Operation::Union,
        operands: vec![a, b],
        epsilon: 1e-6,
    })
    .unwrap();
    assert_eq!(r.regions.len(), 2);
    assert!((r.regions.iter().map(|r| r.area).sum::<f64>() - 0.03125).abs() < 1e-9);
}
