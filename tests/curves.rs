use pathfinder_research::{
    boolean::{Contour, Operand, Operation, Winding},
    curves::{execute, CurveRequest},
};
fn rect(x: f64, y: f64, w: f64, h: f64, fill: Option<[u8; 3]>) -> Operand {
    Operand {
        contours: vec![Contour::Polygon {
            points: vec![[x, y], [x + w, y], [x + w, y + h], [x, y + h]],
        }],
        winding: Winding::NonZero,
        fill,
    }
}
fn req(operation: Operation, operands: Vec<Operand>) -> CurveRequest {
    CurveRequest {
        operation,
        operands,
        epsilon: 1e-6,
    }
}
#[test]
fn all_ten() {
    let a = rect(0., 0., 100., 100., Some([1, 2, 3]));
    let b = rect(50., 25., 100., 100., Some([4, 5, 6]));
    for (op, area, n) in [
        (Operation::Union, 16250., 1),
        (Operation::Difference, 6250., 1),
        (Operation::Intersection, 3750., 1),
        (Operation::Xor, 12500., 2),
        (Operation::MinusBack, 6250., 1),
        (Operation::Divide, 16250., 3),
        (Operation::Trim, 16250., 2),
        (Operation::Merge, 16250., 2),
        (Operation::Crop, 3750., 1),
    ] {
        let r = execute(&req(op, vec![a.clone(), b.clone()])).unwrap();
        assert!(
            (r.regions.iter().map(|x| x.area).sum::<f64>() - area).abs() < 1e-6,
            "{op:?}"
        );
        assert_eq!(r.regions.len(), n, "{op:?}");
    }
    let r = execute(&req(Operation::Outline, vec![a, b])).unwrap();
    let len: f64 = r
        .edges
        .iter()
        .flat_map(|e| &e.segments)
        .map(|c| (c[3][0] - c[0][0]).hypot(c[3][1] - c[0][1]))
        .sum();
    assert!((len - 800.).abs() < 1e-6);
}
#[test]
fn cubic_preserved() {
    let a = Operand {
        contours: vec![Contour::Cubic {
            segments: vec![
                [[0., 0.], [0., 100.], [100., 100.], [100., 0.]],
                [[100., 0.], [100., 0.], [0., 0.], [0., 0.]],
            ],
        }],
        winding: Winding::NonZero,
        fill: Some([1, 2, 3]),
    };
    let b = rect(25., -5., 50., 90., Some([4, 5, 6]));
    let r = execute(&req(Operation::Intersection, vec![a, b])).unwrap();
    assert_eq!(r.regions.len(), 1);
    assert!(r.regions[0]
        .contours
        .iter()
        .flatten()
        .any(|c| c[1] != c[0] && c[2] != c[3]));
    assert!(r.regions[0].contours.iter().map(Vec::len).sum::<usize>() < 16);
    assert!(r.regions[0].area > 3500. && r.regions[0].area < 3750.);
}
#[test]
fn mixed_winding_hole_and_island() {
    let mut a = rect(0., 0., 100., 100., Some([1, 2, 3]));
    a.contours
        .push(rect(25., 25., 50., 50., None).contours.remove(0));
    a.winding = Winding::EvenOdd;
    let b = rect(35., 35., 30., 30., Some([4, 5, 6]));
    let r = execute(&req(Operation::Union, vec![a.clone(), b.clone()])).unwrap();
    assert_eq!(r.regions.len(), 2);
    assert!(r.regions.iter().any(|r| r.contours.len() == 2));
    assert!((r.regions.iter().map(|r| r.area).sum::<f64>() - 8400.).abs() < 1e-6);
    assert!(execute(&req(Operation::Intersection, vec![a, b]))
        .unwrap()
        .regions
        .is_empty());
}
#[test]
fn invalid() {
    let mut r = req(
        Operation::Union,
        vec![rect(0., 0., 10., 10., None), rect(0., 0., 5., 5., None)],
    );
    r.epsilon = f64::NAN;
    assert!(execute(&r).is_err());
    r.epsilon = 1e-6;
    r.operands[0].contours = vec![Contour::Cubic {
        segments: vec![[[0., 0.], [0., 10.], [10., 10.], [10., 0.]]],
    }];
    assert!(execute(&r).is_err());
}
