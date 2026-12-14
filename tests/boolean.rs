use pathfinder_research::boolean::{
    execute, execute_json, BooleanRequest, Contour, Operand, Operation, Winding,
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
fn req(operation: Operation, operands: Vec<Operand>) -> BooleanRequest {
    BooleanRequest {
        operation,
        operands,
        grid_size: 1.0,
        curve_tolerance: None,
    }
}
fn area(r: &pathfinder_research::boolean::BooleanResult) -> i128 {
    r.regions
        .iter()
        .map(|s| s.area2_grid.parse::<i128>().unwrap())
        .sum()
}
#[test]
fn baseline_all_ten() {
    let a = rect(0., 0., 100., 100., Some([220, 30, 50]));
    let b = rect(50., 25., 100., 100., Some([25, 100, 230]));
    for (op, expected, n) in [
        (Operation::Union, 32500, 1),
        (Operation::Difference, 12500, 1),
        (Operation::Intersection, 7500, 1),
        (Operation::Xor, 25000, 2),
        (Operation::MinusBack, 12500, 1),
        (Operation::Divide, 32500, 3),
        (Operation::Trim, 32500, 2),
        (Operation::Merge, 32500, 2),
        (Operation::Crop, 7500, 1),
    ] {
        let r = execute(&req(op, vec![a.clone(), b.clone()])).unwrap();
        assert_eq!(area(&r), expected, "{op:?}");
        assert_eq!(r.regions.len(), n, "{op:?}");
    }
    let r = execute(&req(Operation::Outline, vec![a, b])).unwrap();
    assert!(r.outline_experimental);
    let len: i64 = r
        .edges
        .iter()
        .map(|e| (e.end[0] - e.start[0]).abs() + (e.end[1] - e.start[1]).abs())
        .sum();
    assert_eq!(len, 800);
    assert!(r.regions.is_empty());
}
#[test]
fn winding_and_holes() {
    let mut a = rect(0., 0., 100., 100., Some([1, 2, 3]));
    let hole = rect(25., 25., 50., 50., None).contours.remove(0);
    a.contours.push(hole);
    a.winding = Winding::EvenOdd;
    let b = rect(35., 35., 30., 30., Some([4, 5, 6]));
    let r = execute(&req(Operation::Union, vec![a.clone(), b.clone()])).unwrap();
    assert_eq!(area(&r), 16800);
    assert_eq!(r.regions.len(), 2);
    assert!(r.regions.iter().any(|p| p.contours.len() == 2));
    assert!(
        execute(&req(Operation::Intersection, vec![a.clone(), b.clone()]))
            .unwrap()
            .regions
            .is_empty()
    );
    a.winding = Winding::NonZero;
    assert_eq!(
        area(&execute(&req(Operation::Intersection, vec![a, b])).unwrap()),
        1800
    );
}
#[test]
fn vertex_touch_and_empty_are_not_fallback() {
    let a = rect(0., 0., 10., 10., Some([1, 2, 3]));
    let b = rect(10., 10., 10., 10., Some([4, 5, 6]));
    assert_eq!(
        execute(&req(Operation::Union, vec![a.clone(), b.clone()]))
            .unwrap()
            .regions
            .len(),
        2
    );
    assert!(execute(&req(Operation::Intersection, vec![a.clone(), b]))
        .unwrap()
        .regions
        .is_empty());
    assert!(execute(&req(Operation::Xor, vec![a.clone(), a]))
        .unwrap()
        .regions
        .is_empty());
}
#[test]
fn same_paint_merge_and_unpainted_cut() {
    let a = rect(0., 0., 100., 100., Some([1, 2, 3]));
    let b = rect(50., 25., 100., 100., Some([1, 2, 3]));
    assert_eq!(
        execute(&req(Operation::Merge, vec![a.clone(), b.clone()]))
            .unwrap()
            .regions
            .len(),
        1
    );
    assert_eq!(
        execute(&req(Operation::Trim, vec![a.clone(), b]))
            .unwrap()
            .regions
            .len(),
        2
    );
    let cutter = rect(50., 25., 100., 100., None);
    let d = execute(&req(Operation::Divide, vec![a.clone(), cutter.clone()])).unwrap();
    assert_eq!(area(&d), 20000);
    assert_eq!(d.regions.len(), 2);
    let c = execute(&req(Operation::Crop, vec![a, cutter])).unwrap();
    assert_eq!(area(&c), 7500);
    assert_eq!(c.regions[0].fill, Some([1, 2, 3]));
}
#[test]
fn cubic_requires_explicit_linearization() {
    let mut a = rect(0., 0., 100., 100., Some([1, 2, 3]));
    a.contours = vec![Contour::Cubic {
        segments: vec![
            [[0., 0.], [0., 100.], [100., 100.], [100., 0.]],
            [[100., 0.], [100., 0.], [0., 0.], [0., 0.]],
        ],
    }];
    let b = rect(25., -5., 50., 90., Some([4, 5, 6]));
    let mut r = req(Operation::Intersection, vec![a, b]);
    r.grid_size = 1e-6;
    assert!(execute(&r).is_err());
    r.curve_tolerance = Some(0.01);
    let result = execute(&r).unwrap();
    assert_eq!(result.geometry, "linearized");
    assert_eq!(result.regions.len(), 1);
    // Analytic area of the center crop is between 3500 and 3750 pt².
    let area = area(&result) as f64 * result.grid_size.powi(2) / 2.;
    assert!(area > 3500. && area < 3750., "{area}");
}
#[test]
fn general_polygons_and_self_intersection() {
    let poly = |p: Vec<[f64; 2]>| Operand {
        contours: vec![Contour::Polygon { points: p }],
        winding: Winding::EvenOdd,
        fill: Some([1, 2, 3]),
    };
    let a = poly(vec![[0., 0.], [20., 0.], [10., 20.]]);
    let b = poly(vec![[0., 20.], [20., 20.], [10., 0.]]);
    let u = area(&execute(&req(Operation::Union, vec![a.clone(), b.clone()])).unwrap());
    let i = area(&execute(&req(Operation::Intersection, vec![a.clone(), b.clone()])).unwrap());
    let x = area(&execute(&req(Operation::Xor, vec![a.clone(), b.clone()])).unwrap());
    assert_eq!(u + i, 800);
    assert_eq!(x, u - i);
    let bow = poly(vec![[0., 0.], [10., 10.], [0., 10.], [10., 0.]]);
    let b = rect(20., 20., 1., 1., Some([1, 2, 3]));
    let r = execute(&req(Operation::Union, vec![bow, b])).unwrap();
    assert_eq!(area(&r), 102);
}
#[test]
fn rejects_invalid_and_excessive_input() {
    assert!(execute_json(r#"{"operation":"union","operands":[]}"#).is_err());
    assert!(execute_json(r#"{"operation":"union","operands":[],"unknown":0}"#).is_err());
    let a = rect(0., 0., 1., 1., Some([1, 2, 3]));
    let mut b = rect(0., 0., 1., 1., Some([1, 2, 3]));
    b.contours = vec![Contour::Polygon {
        points: vec![[0., 0.]; 8193],
    }];
    assert!(execute(&req(Operation::Union, vec![a.clone(), b])).is_err());
    let mut r = req(Operation::Union, vec![a.clone(), a.clone()]);
    r.grid_size = f64::NAN;
    assert!(execute(&r).is_err());
    r.grid_size = 1.;
    r.operands[0].contours = vec![Contour::Polygon {
        points: vec![[0., 0.], [0.1, 0.], [0., 0.1]],
    }];
    assert!(execute(&r).is_err());
}
#[test]
fn rectangle_set_identities_randomized() {
    let mut s = 42u64;
    let mut rnd = || {
        s = s.wrapping_mul(6364136223846793005).wrapping_add(1);
        ((s >> 32) % 100) as f64
    };
    for _ in 0..500 {
        let (x, y, w, h) = (rnd(), rnd(), rnd() + 1., rnd() + 1.);
        let a = rect(x, y, w, h, Some([1, 2, 3]));
        let (x2, y2, w2, h2) = (rnd(), rnd(), rnd() + 1., rnd() + 1.);
        let b = rect(x2, y2, w2, h2, Some([4, 5, 6]));
        let ab = 2. * w * h;
        let bb = 2. * w2 * h2;
        let expected = 2.
            * ((x + w).min(x2 + w2) - x.max(x2)).max(0.)
            * ((y + h).min(y2 + h2) - y.max(y2)).max(0.);
        let run = |op| area(&execute(&req(op, vec![a.clone(), b.clone()])).unwrap());
        assert_eq!(run(Operation::Intersection), expected as i128);
        assert_eq!(run(Operation::Union), (ab + bb - expected) as i128);
        assert_eq!(run(Operation::Xor), (ab + bb - 2. * expected) as i128);
        assert_eq!(run(Operation::Difference), (ab - expected) as i128);
        assert_eq!(run(Operation::MinusBack), (bb - expected) as i128);
        assert_eq!(run(Operation::Divide), (ab + bb - expected) as i128);
        assert_eq!(run(Operation::Trim), (ab + bb - expected) as i128);
        assert_eq!(run(Operation::Crop), expected as i128);
    }
}
