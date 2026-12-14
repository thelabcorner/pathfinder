# I. Cubic approximation, conditioning and reconstruction

## Global interpolation bound

Let B(t) = sum of the four cubic Bernstein basis functions multiplied by control points P0,...,P3. Let D0 = P0 - 2P1 + P2 and D1 = P1 - 2P2 + P3. Then B''(t) = 6[(1-t)D0 + tD1]. For the infinity norm, convexity gives max ||B''|| <= 6M, where M = max(||D0||,||D1||). Equality holds because the endpoints attain the maximum.

For a scalar twice differentiable function f on [a,b], subtract the linear interpolant L. The interpolation remainder at interior t equals f''(xi)(t-a)(t-b)/2 for some xi in (a,b), by two applications of Rolle's theorem to the remainder after subtracting an appropriate multiple of (t-a)(t-b). Consequently |f-L| <= (b-a)^2 max |f''|/8. Apply this componentwise to B:

![Interpolation bound](../../assets/math/bound.svg)

With h = 2^-n, the bound is 3M/(4*4^n). For allowed error epsilon, a sufficient integer depth is max(0,ceil(log4(3M/(4 epsilon)))). The minimum depth for this *bound* need not be the minimum depth for the actual curve. Canonical line cubics with collapsed endpoint handles are special: their locus is a line but their parametrization is nonlinear. Intersect the chord once, recover t from s = 3t² - 2t³ (monotone on [0,1]); do not incorrectly identify s with t.

The resemblance to Wang-type tessellation is structural, not evidence of shared source code. See Skia's [WangsFormula.h](https://skia.googlesource.com/skia/+/401c397f7235/src/gpu/tessellate/WangsFormula.h).

## Behavioral threshold

The nominal 10 micron precision corresponds to epsilon = 720/25400 pt. Let q = 2^-14 pt. A candidate upward quantization gives epsilon_q = q ceil(epsilon/q) = 465q, and tau = 4 epsilon_q/3 = 620q = 0.037841796875 pt.

The prospectively sampled transition is between 0.037840 and 0.037843 pt. In 36 independent threshold probes, the predicted dyadic depth produced contacts within the diagonal grid tolerance. The earlier unrounded theoretical threshold was outside that bracket. This supports the quantized bound at the tested default setting; it does not prove a general precision staircase.

The 218 scored isolated curve/line contacts from the original corpus have RMSE 0.00003948 pt, 211 within sqrt(2)q. These include development and prospective data. See the independent contact association in tools/score.mjs.

## Forward differences

For polynomial B(t)=a+bt+ct²+dt³ and step h, initialize V=a, F1=bh+ch²+dh³, F2=2ch²+6dh³ and F3=6dh³. In exact arithmetic, update V += F1, F1 += F2, F2 += F3 in that order. Induction from finite differences proves V after k iterations equals B(kh). This is an O(1)-per-sample alternative to repeated De Casteljau evaluations.

It is not established that Illustrator uses this recurrence. Floating-point accumulation and fixed-point arithmetic can differ from evaluation by Bernstein polynomials, especially when cancellation or large origins dominate. A reproducible implementation should keep original parameter identity and compare arithmetic variants separately rather than introduce uncontrolled iterative drift.

## Intersecting the approximants

Given two approximating chords p+s*u and r+t*v, solve s = cross(r-p,v)/cross(u,v), t = cross(r-p,u)/cross(u,v). Parameter interpolation on each source interval recovers a cubic address. Parallel, coincident and zero-length chords need separate treatment; they cannot be resolved by dividing by a tiny determinant.

For two curve approximants with infinity-norm error bounds epsA and epsB, at a shared chord contact I the original curve points at the interpolated parameters satisfy ||A(t)-B(u)||∞ <= epsA + epsB. Euclidean residual is bounded by sqrt(2)(epsA+epsB). This is a *residual* bound, not a bound on displacement to a true crossing.

Write F(t,u)=A(t)-B(u). The Jacobian J=[A'(t),-B'(u)] is invertible at transverse crossings. To first order, parameter error is J^-1 F; the inverse operator norm is 1/sigma_min(J). The determinant magnitude is |A'||B'||sin(theta)|. As theta tends to zero, the inverse can become unbounded. A rigorous local distance bound needs a lower bound on sigma_min throughout a neighborhood, a Lipschitz bound on J, and an existence/uniqueness argument (e.g. a validated interval Newton test). No universal contact position bound follows from the chord tolerance.

## Curve/curve experiment

The supplementary dataset has 24 circle-cubic pair operations across six configurations, including overlap, unequal radii, tangency and separation. Combined with the earlier circle-pair and tangency cases, the study scores 43 operations. It enumerates chord contacts, flags ambiguous pairs, attempts local Newton refinement from each candidate, and associates an output anchor to the locally refined crossing only if the contact is isolated from source anchors and within 0.5 pt. This is a conditional comparison; it does not certify completeness of intersection discovery.

| Metric | Chord prediction | Locally refined curve intersection |
|---|---:|---:|
| Matched contacts | 50 | 50 |
| RMSE, pt | 0.0003262800 | 0.1494003018 |
| Maximum error, pt | 0.0006032881 | 0.2794676185 |
| Within diagonal q increment | 34 | 0 |

60 chord candidates were found; 10 were not eligible for matching. Six cases had ambiguous chord pairs. Contacts recur across different operations on identical geometry, so 50 is not an independent sample size. Near-tangency errors dominate. The first three new transverse intersection fixtures have two matches each with maximum error below 0.000021 pt. Refinement toward the true cubic crossing makes compatibility worse, not better, on this conditional set.

## Endpoint correction theorem

Let C be the exact De Casteljau subinterval with controls Q0,...,Q3. Prescribe endpoint displacements d0 and d1. Set Q0'=Q0+d0, Q1'=Q1+d0, Q2'=Q2+d1, Q3'=Q3+d1. Then C'(0) and C'(1), with primes here denoting derivatives of the reconstructed curve, equal the original endpoint derivatives: 3(Q1-Q0), 3(Q3-Q2). The correction field is

    C_new(t)-C(t) = (b0(t)+b1(t))*d0 + (b2(t)+b3(t))*d1

where b_i are nonnegative Bernstein weights summing to one. Thus in any convex norm the maximum displacement is at most max(||d0||,||d1||). This preserves endpoint tangents, not curvature or the complete original locus.

The original isolated line-contact corpus yields 200 eligible reconstructed handles whose actual neighboring endpoint is the retained P3. Matching the immediate neighbor prevents comparing controls on different subintervals.

| Control hypothesis | RMSE, pt | Within diagonal q increment |
|---|---:|---:|
| Raw De Casteljau contact handle | 0.0096946710 | 6/200 |
| Translate with observed anchor | 0.0000690953 | 177/200 |
| Unchanged retained-end handle | 0.0000312947 | 199/200 |

The corrected model improves the contact-adjacent RMSE by about 140.3 times. It uses the observed anchor and therefore tests reconstruction conditional on the contact, not independent end-to-end prediction.

## Exact-in-real-arithmetic signed area

For cubic power coefficients C_i, B(t)=sum C_i t^i. Green's theorem yields the signed area of a closed contour by summing the edge integral (1/2) integral cross(B,B') dt. Expanding the polynomial gives:

    A_edge = (1/2) sum(i=0..3, j=1..3) j cross(C_i,C_j)/(i+j).

Translation to a common contour origin reduces cancellation. The integral is algebraic area and is not a union-area formula for self-intersecting contours. In the captured coordinate convention the reported Illustrator area has the opposite sign to this integral.

Across 1,441 captured closed output paths, the opposite-sign area residual has RMSE 1.3331e-10 pt² and maximum 3.0923e-9 pt². This independently verifies consistency of captured anchors and handles with reported areas; it does not establish the algorithm Illustrator uses to compute area.

All results are generated by [study-numerics.mjs](../../tools/study-numerics.mjs) and recorded in [numerical-studies.json](../data/numerical-studies.json).