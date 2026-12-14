use pathfinder_research::{
    boolean::{self, BooleanRequest, Contour, Operand, Operation, Winding},
    curves::{self, CurveRequest},
};
use std::{hint::black_box, time::Instant};
fn rectangle(x: f64, y: f64, w: f64, h: f64, i: usize) -> Operand {
    Operand {
        contours: vec![Contour::Polygon {
            points: vec![[x, y], [x + w, y], [x + w, y + h], [x, y + h]],
        }],
        winding: Winding::NonZero,
        fill: Some([i as u8 * 11, 60, 100]),
    }
}
fn circle(x: f64, y: f64, r: f64, i: usize) -> Operand {
    let k = 0.5522847498307936 * r;
    let segments = vec![
        [[x + r, y], [x + r, y + k], [x + k, y + r], [x, y + r]],
        [[x, y + r], [x - k, y + r], [x - r, y + k], [x - r, y]],
        [[x - r, y], [x - r, y - k], [x - k, y - r], [x, y - r]],
        [[x, y - r], [x + k, y - r], [x + r, y - k], [x + r, y]],
    ];
    Operand {
        contours: vec![Contour::Cubic { segments }],
        winding: Winding::NonZero,
        fill: Some([i as u8 * 11, 60, 100]),
    }
}
fn measure(mut f: impl FnMut(), n: usize) -> (f64, f64) {
    for _ in 0..100 {
        f();
    }
    let mut v = Vec::with_capacity(n);
    for _ in 0..n {
        let start = Instant::now();
        f();
        v.push(start.elapsed().as_secs_f64() * 1000.);
    }
    v.sort_by(f64::total_cmp);
    (v[n / 2], v[(n * 95 / 100).min(n - 1)])
}
fn main() {
    let fixtures = [
        (
            "two-rectangles",
            vec![
                rectangle(0., 0., 100., 100., 1),
                rectangle(50., 25., 100., 100., 2),
            ],
            Operation::Union,
        ),
        (
            "eight-rectangles",
            (0..8)
                .map(|i| rectangle(i as f64 * 13., (i % 3) as f64 * 17., 100., 100., i))
                .collect(),
            Operation::Divide,
        ),
        (
            "sixteen-rectangles",
            (0..16)
                .map(|i| rectangle(i as f64 * 9., (i % 4) as f64 * 13., 90., 80., i))
                .collect(),
            Operation::Trim,
        ),
        (
            "two-circles",
            vec![circle(0., 0., 50., 1), circle(60., 0., 50., 2)],
            Operation::Intersection,
        ),
    ];
    println!("fixture,backend,p50_ms,p95_ms,iterations");
    for (name, operands, operation) in fixtures {
        let polygon = BooleanRequest {
            operation,
            operands: operands.clone(),
            grid_size: 1e-6,
            curve_tolerance: Some(0.02),
        };
        let curve = CurveRequest {
            operation,
            operands,
            epsilon: 1e-6,
        };
        let (p50, p95) = measure(
            || {
                black_box(boolean::execute(black_box(&polygon)).unwrap());
            },
            1000,
        );
        println!("{name},grid,{p50:.6},{p95:.6},1000");
        let (p50, p95) = measure(
            || {
                black_box(curves::execute(black_box(&curve)).unwrap());
            },
            1000,
        );
        println!("{name},curves,{p50:.6},{p95:.6},1000");
    }
}
