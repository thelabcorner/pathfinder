//! Exact rational projection of isolated cubic contacts. Sylvester
//! determinants eliminate one parameter; square-free Sturm sequences
//! count distinct real roots. Projection candidates are not equivalent
//! to certified real parameter pairs (complex and out-of-domain partners
//! can occur). Hull filtering is exact and cannot exclude a real contact.
use crate::geometry::{disjoint, halves, IntegerCubic, IsolationRequest, WideCubic};
use crate::Result;
use num_bigint::BigInt;
use num_rational::BigRational as Rat;
use num_traits::{One, Signed, Zero};
use serde::Serialize;
type Poly = Vec<Rat>;

fn integer(x: i64) -> Rat {
    Rat::from_integer(BigInt::from(x))
}
fn trim(mut p: Poly) -> Poly {
    while p.last().is_some_and(Zero::is_zero) {
        p.pop();
    }
    p
}
fn add(a: &Poly, b: &Poly, negative: bool) -> Poly {
    let mut r = a.clone();
    r.resize(a.len().max(b.len()), Rat::zero());
    for (i, x) in b.iter().enumerate() {
        if negative {
            r[i] -= x;
        } else {
            r[i] += x;
        }
    }
    trim(r)
}
fn mul(a: &Poly, b: &Poly) -> Poly {
    if a.is_empty() || b.is_empty() {
        return vec![];
    }
    let mut r = vec![Rat::zero(); a.len() + b.len() - 1];
    for (i, x) in a.iter().enumerate() {
        for (j, y) in b.iter().enumerate() {
            r[i + j] += x * y;
        }
    }
    trim(r)
}
fn divrem(a: &Poly, b: &Poly) -> (Poly, Poly) {
    assert!(!b.is_empty());
    let mut r = a.clone();
    let mut q = vec![Rat::zero(); a.len().saturating_sub(b.len()) + 1];
    while !r.is_empty() && r.len() >= b.len() {
        let k = r.len() - b.len();
        let v = r.last().unwrap() / b.last().unwrap();
        q[k] = v.clone();
        for (j, x) in b.iter().enumerate() {
            r[k + j] -= &v * x;
        }
        r = trim(r);
    }
    (trim(q), r)
}
fn derivative(a: &Poly) -> Poly {
    trim(
        a.iter()
            .enumerate()
            .skip(1)
            .map(|(i, x)| x * integer(i as i64))
            .collect(),
    )
}
fn monic(mut p: Poly) -> Poly {
    if let Some(v) = p.last().cloned() {
        for x in &mut p {
            *x /= &v;
        }
    }
    p
}
fn gcd(mut a: Poly, mut b: Poly) -> Poly {
    while !b.is_empty() {
        let r = divrem(&a, &b).1;
        a = b;
        b = r;
    }
    monic(a)
}
fn eval(p: &Poly, t: &Rat) -> Rat {
    p.iter().rev().fold(Rat::zero(), |a, x| a * t + x)
}
fn power(c: &IntegerCubic, j: usize) -> Poly {
    let [a, b, c, d] = [c[0][j], c[1][j], c[2][j], c[3][j]];
    trim(vec![
        integer(a),
        integer(3 * (b - a)),
        integer(3 * (a - 2 * b + c)),
        integer(d - 3 * c + 3 * b - a),
    ])
}
fn equation(a: &IntegerCubic, b: &IntegerCubic, j: usize) -> Vec<Poly> {
    let mut p = power(a, j);
    let q = power(b, j);
    if p.is_empty() {
        p.push(Rat::zero());
    }
    if let Some(x) = q.first() {
        p[0] -= x;
    }
    let mut r = vec![trim(p)];
    for x in q.iter().skip(1) {
        r.push(vec![-x]);
    }
    while r.last().is_some_and(Vec::is_empty) {
        r.pop();
    }
    r
}
// Determinant in Q[t] by subset DP; n<=6. No division by a
// parameter polynomial or cancellation-sensitive floating evaluation.
fn resultant(a: &IntegerCubic, b: &IntegerCubic) -> Poly {
    let f = equation(a, b, 0);
    let g = equation(a, b, 1);
    if f.is_empty() || g.is_empty() {
        return vec![];
    }
    let m = f.len() - 1;
    let n = g.len() - 1;
    let size = m + n;
    if size == 0 {
        return gcd(f[0].clone(), g[0].clone());
    }
    let mut matrix = vec![vec![Vec::new(); size]; size];
    for i in 0..n {
        matrix[i][i..i + m + 1].clone_from_slice(&f);
    }
    for i in 0..m {
        matrix[n + i][i..i + n + 1].clone_from_slice(&g);
    }
    let mut dp = vec![Poly::new(); 1usize << size];
    dp[0] = vec![Rat::one()];
    for mask in 0..(1usize << size) - 1 {
        if dp[mask].is_empty() {
            continue;
        }
        let row = mask.count_ones() as usize;
        for (j, coefficient) in matrix[row].iter().enumerate() {
            if mask & (1 << j) != 0 || coefficient.is_empty() {
                continue;
            }
            let term = mul(&dp[mask], coefficient);
            let k = mask | 1 << j;
            dp[k] = add(&dp[k], &term, (mask >> (j + 1)).count_ones() & 1 != 0);
        }
    }
    dp.pop().unwrap()
}
#[derive(Clone, Debug, Serialize)]
pub struct RootCell {
    pub lo: u32,
    pub hi: u32,
    pub depth: u8,
    pub distinct_roots: u32,
}
fn sturm(p: &Poly) -> Vec<Poly> {
    let d = derivative(p);
    let g = gcd(p.clone(), d);
    let q = monic(divrem(p, &g).0);
    let qd = derivative(&q);
    let mut s = vec![q];
    if qd.is_empty() {
        return s;
    }
    s.push(qd);
    loop {
        let n = s.len();
        let r = divrem(&s[n - 2], &s[n - 1]).1;
        if r.is_empty() {
            break;
        }
        // Scale by positive magnitude only (preserve Sturm signs).
        let v = r.last().unwrap().abs();
        s.push(r.into_iter().map(|x| -x / &v).collect());
    }
    s
}
fn variation(s: &[Poly], t: &Rat) -> u32 {
    let mut prev = 0;
    let mut count = 0;
    for p in s {
        let x = eval(p, t);
        let sign = if x.is_positive() {
            1
        } else if x.is_negative() {
            -1
        } else {
            0
        };
        if sign == 0 {
            continue;
        }
        if prev != 0 && prev != sign {
            count += 1;
        }
        prev = sign;
    }
    count
}
fn root_cells(p: &Poly, depth: u8) -> Vec<RootCell> {
    if p.len() <= 1 {
        return vec![];
    }
    let s = sturm(p);
    let denom = 1u32 << depth;
    let v = |i: u32| variation(&s, &Rat::new(BigInt::from(i), BigInt::from(denom)));
    let mut out = Vec::new();
    if p[0].is_zero() {
        out.push(RootCell {
            lo: 0,
            hi: 0,
            depth,
            distinct_roots: 1,
        });
    }
    let mut stack = vec![(0, denom, v(0), v(denom))];
    // For square-free polynomials, V(a)-V(b) counts roots in (a,b].
    // Zero at the left domain boundary is added separately.
    while let Some((lo, hi, vl, vh)) = stack.pop() {
        if vl <= vh {
            continue;
        }
        if hi - lo == 1 {
            out.push(RootCell {
                lo,
                hi,
                depth,
                distinct_roots: vl - vh,
            });
            continue;
        }
        let mid = (lo + hi) / 2;
        let vm = v(mid);
        stack.push((mid, hi, vm, vh));
        stack.push((lo, mid, vl, vm));
    }
    out
}
fn hull(c: IntegerCubic, r: &RootCell) -> WideCubic {
    let mut h = c.map(|p| p.map(i128::from));
    if r.hi == 0 {
        return [[h[0][0] << (3 * r.depth), h[0][1] << (3 * r.depth)]; 4];
    }
    for bit in (0..r.depth).rev() {
        h = halves(h)[((r.lo >> bit) & 1) as usize];
    }
    h
}
// Poincare-Miranda plus a strictly diagonally dominant transformed
// Jacobian. All comparisons are BigInt; the equal dyadic scale cancels.
// The lower faces must be strictly negative to respect the half-open
// Sturm cells; the upper faces may be zero.
fn certify(a: &WideCubic, b: &WideCubic) -> bool {
    let tangent = |c: &WideCubic| -> [BigInt; 2] {
        std::array::from_fn(|j| {
            BigInt::from((c[1][j] - c[0][j]) + 2 * (c[2][j] - c[1][j]) + (c[3][j] - c[2][j]))
        })
    };
    let v = tangent(a);
    let w = tangent(b).map(|x| -x);
    let det = &v[0] * &w[1] - &v[1] * &w[0];
    if det.is_zero() {
        return false;
    }
    let sign = if det.is_positive() {
        BigInt::one()
    } else {
        -BigInt::one()
    };
    let row1 = [&w[1] * &sign, -&w[0] * &sign];
    let row2 = [-&v[1] * &sign, &v[0] * &sign];
    let dot =
        |r: &[BigInt; 2], p: [i128; 2]| &r[0] * BigInt::from(p[0]) + &r[1] * BigInt::from(p[1]);
    let diff = |x: [i128; 2], y: [i128; 2]| [x[0] - y[0], x[1] - y[1]];
    if !b.iter().all(|&p| dot(&row1, diff(a[0], p)).is_negative())
        || !b.iter().all(|&p| !dot(&row1, diff(a[3], p)).is_negative())
        || !a.iter().all(|&p| dot(&row2, diff(p, b[0])).is_negative())
        || !a.iter().all(|&p| !dot(&row2, diff(p, b[3])).is_negative())
    {
        return false;
    }
    let derivatives = |row: &[BigInt; 2], c: &WideCubic, neg: bool| -> Vec<BigInt> {
        c.windows(2)
            .map(|p| {
                let x = dot(row, diff(p[1], p[0]));
                if neg {
                    -x
                } else {
                    x
                }
            })
            .collect()
    };
    let a1 = derivatives(&row1, a, false);
    let b1 = derivatives(&row1, b, true);
    let a2 = derivatives(&row2, a, false);
    let b2 = derivatives(&row2, b, true);
    a1.iter().min().unwrap() > &b1.iter().map(Signed::abs).max().unwrap()
        && b2.iter().min().unwrap() > &a2.iter().map(Signed::abs).max().unwrap()
}
#[derive(Clone, Debug, Serialize)]
pub struct AlgebraicResult {
    pub classification: &'static str,
    /// Ascending power coefficients, exact integers/rationals.
    pub resultant_a: Vec<String>,
    pub resultant_b: Vec<String>,
    pub a_roots: Vec<RootCell>,
    pub b_roots: Vec<RootCell>,
    /// Indices into root-cell arrays, not a claim of existence.
    pub candidate_pairs: Vec<[usize; 2]>,
    /// Each pair is certified to contain exactly one real intersection.
    /// Other candidates are explicitly unresolved; no numeric guessing.
    pub certified_pairs: Vec<[usize; 2]>,
}
pub fn project(r: &IsolationRequest) -> Result<AlgebraicResult> {
    if !(1..=24).contains(&r.depth)
        || r.a
            .iter()
            .chain(r.b.iter())
            .flatten()
            .any(|x| x.unsigned_abs() > 1_000_000)
    {
        return Err("integer isolation domain exceeded");
    }
    let a = resultant(&r.a, &r.b);
    let b = resultant(&r.b, &r.a);
    let coefficients = |p: &Poly| p.iter().map(ToString::to_string).collect::<Vec<_>>();
    let mut result = AlgebraicResult {
        classification: "unresolved-common-component-or-degeneracy",
        resultant_a: coefficients(&a),
        resultant_b: coefficients(&b),
        a_roots: vec![],
        b_roots: vec![],
        candidate_pairs: vec![],
        certified_pairs: vec![],
    };
    if a.is_empty() || b.is_empty() {
        return Ok(result);
    }
    result.a_roots = root_cells(&a, r.depth);
    result.b_roots = root_cells(&b, r.depth);
    let ah: Vec<_> = result.a_roots.iter().map(|c| hull(r.a, c)).collect();
    let bh: Vec<_> = result.b_roots.iter().map(|c| hull(r.b, c)).collect();
    for (i, x) in ah.iter().enumerate() {
        for (j, y) in bh.iter().enumerate() {
            if !disjoint(x, y) {
                result.candidate_pairs.push([i, j]);
                if result.a_roots[i].lo < result.a_roots[i].hi
                    && result.b_roots[j].lo < result.b_roots[j].hi
                    && certify(x, y)
                {
                    result.certified_pairs.push([i, j]);
                }
            }
        }
    }
    result.classification = if result.candidate_pairs.is_empty() {
        "certified-disjoint"
    } else {
        "algebraic-projection-candidates"
    };
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn repeated_and_endpoint_roots() {
        // t(t-1)(2t-1)^2 has three distinct roots.
        let p = vec![0, -1, 5, -8, 4].into_iter().map(integer).collect();
        let r = root_cells(&p, 8);
        assert_eq!(r.iter().map(|c| c.distinct_roots).sum::<u32>(), 3);
        assert_eq!(r[0].hi, 0);
        assert_eq!(r[1].hi, 128);
        assert_eq!(r[2].hi, 256);
    }
    #[test]
    fn miranda_unique_transverse() {
        let a = [[0, 0], [1, 0], [2, 0], [3, 0]];
        let b = [[1, -1], [1, 0], [1, 1], [1, 2]];
        assert!(certify(&a, &b));
        assert!(!certify(&a, &a));
        let r = project(&IsolationRequest {
            a: a.map(|p| p.map(|x| x as i64)),
            b: b.map(|p| p.map(|x| x as i64)),
            depth: 16,
        })
        .unwrap();
        assert_eq!(r.certified_pairs.len(), 1);
    }
}
