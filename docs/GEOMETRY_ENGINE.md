# Geometry extensions

These APIs are separate from the experimental Adobe numerical model and from
the closed-path Boolean operations. All four actions use the same Rust
implementation in the native CLI, WASM, TypeScript and Python.

## Finite centerline slicing

Pass the following JSON to the CLI with --geometry:

    {"action":"slice","request":{
      "subject":{"contours":[{"kind":"polygon","points":[[0,0],[100,0],[100,100],[0,100]]}],"fill":[25,100,230]},
      "cutters":[{"kind":"polygon","points":[[-20,50],[50,80],[120,50]]}],
      "grid_size":0.00006103515625
    }}

The subject is normalized with its own winding rule. Each cutter is a finite
open polyline or continuous open cubic sequence. For cubic cutters or subject
cubics, specify curve_tolerance to opt into bounded input linearization.
The string-overlay topology does not close the cutter or give it thickness.
An interior dangling cutter does not divide a region. Holes and multiple
cutters are supported. Output uses the same integer grid and region hierarchy
as the grid Boolean engine. Both before_area2_grid and after_area2_grid are
returned; intersection snapping can change area for oblique boundaries.
Input, output and conservative pair-work budgets are shared with grid overlay.

The recorded open-divide Illustrator fixture has regions of 6928.57055664062
and 3071.42944335938 square points. At the candidate 2^-14 point grid, this
implementation reproduces both areas within 0.004 square points, conserves
the integer-grid area, and preserves the subject paint. This is one measured
fixture, not unrestricted Adobe compatibility. Open cutters do not yet
participate directly in the multi-operand Boolean API.

## Stroke expansion

    {"action":"expandStroke","request":{
      "paths":[{"segments":[[[0,0],[0,0],[100,0],[100,0]]],"closed":false}],
      "width":10,"tolerance":0.001,"cap":"round","join":"miter",
      "miter_limit":4,"dash_pattern":[10,5,3],"dash_offset":0,"normalize":true
    }}

Paths use explicit continuous cubic segments (canonical lines repeat each
endpoint). Closed paths require an explicit closing segment. Stroke width is
positive, caps are butt, round or square, joins are miter, bevel or round.
Odd dash patterns are duplicated and the offset is reduced modulo the positive
period. Zero dash lengths and zero-length segments are deliberately refused.
The control polygon length bounds dash subdivision admission work.

Kurbo produces the raw nonzero-filled stroke geometry, which can contain
self-overlaps. Its implicit fill closures are made explicit. Optional
normalize=true uses the separate curve-native winding topology to regularize
the result; its 256-segment source budget applies to the expanded outline.
No hidden fallback occurs if that budget is exceeded. The result contains
closed cubic contours; it can be passed to the existing Boolean engines.
The requested tolerance is the offset-fit tolerance, not a certified
global Hausdorff bound; upstream round caps and joins use a separate
fixed arc approximation tolerance. Analytic tests cover flat and square caps,
round-cap approximation, dashes and a normalized rectangular stroke with a
hole. For a 100 by 100 square and width 10, raw algebraic area was 4100,
while regularized filled area is 4000; do not equate the two.

The action accepts at most 256 source segments, 16,384 raw output segments,
32 authored dash entries, and a conservative 4096 dash-step budget.
Coordinates, width and tolerance are bounded. Use worker/process isolation
for untrusted jobs, because an upstream solver cannot be interrupted by
post-output validation. This is constant-width stroke geometry, not general
Illustrator appearance, stroke alignment, variable widths, blends or effects.

## Exact algebraic contact analysis

The exact actions take integer-valued cubic controls in [-1000000,1000000]
and a dyadic depth between 1 and 24. They are opt-in and do not replace the
floating sweep engine or the measured Adobe chord kernel.

    {"action":"algebraicProject","request":{
      "a":[[0,0],[0,100],[100,100],[100,0]],
      "b":[[50,-10],[50,-10],[50,100],[50,100]],"depth":20
    }}

The paired equations are A_x(t)-B_x(u)=0 and A_y(t)-B_y(u)=0. Their
Sylvester determinants eliminate u and, symmetrically, t. Determinants
are computed in the exact rational polynomial ring by subset dynamic
programming on at most a 6 by 6 matrix. Square-free reduction uses the
polynomial GCD with its derivative; Sturm sequences count distinct real
roots on [0,1]. Every returned cell (lo/2^depth, hi/2^depth] has an exact
root count; an exact root at zero is represented separately by [0,0].
The coefficient arrays are ascending power coefficients encoded as exact
rational strings. Nonconstant polynomial degree is bounded by the cubic
input, independent of coordinate magnitudes within the admitted domain.

Projection roots can have complex partners, partners outside the curve
domain, or multiple real partners. Exact dyadic control hulls filter
candidate cell pairs without losing real intersections. For a cubic
split at 1/2, multiplying all child controls by eight makes the entire
subdivision integer. At depth d the scale is 8^d. At d <= 24 the maximum
coordinate magnitude is 10^6 * 2^72, safely inside signed i128. The
standalone isolate action uses the same hull exclusion recursively;
if no boxes survive, disjointness is certified. It returns candidate
boxes rather than numerical contact guesses and refuses work beyond
200,000 pair visits or 8,192 surviving boxes.

For each surviving algebraic pair, construct a rationally exact
preconditioner from the adjugate of the midpoint Jacobian. In the local
cell variables, its first row transforms A-B to a function whose values
on the left face are strictly negative and on the right face nonnegative;
the second row similarly tests the lower and upper parameter faces.
All four signs are certified from Bernstein control values using BigInt
dot products. By the Poincare-Miranda theorem these conditions imply a
zero in the closed rectangle; strict lower signs exclude the open lower
boundaries of the Sturm cells.

Uniqueness is independently certified by strictly positive diagonal
dominance of the transformed Jacobian throughout the rectangle.
The derivative Bernstein controls bound each diagonal from below and
the absolute off-diagonal from above. For any two different parameter
points, integrating the Jacobian along the joining segment preserves
these dominance inequalities. Its average is nonsingular, so their
function values cannot agree. This establishes uniqueness, not just a
small residual. certified_pairs contains only pairs satisfying both
proofs; the remaining candidates are explicitly unresolved.

Zero resultants indicate an unresolved common algebraic component or
degeneracy. Tangency, cusp, nontransverse contact, endpoint cells with
zero width and general coincident intervals may not pass the certificate.
The solver never equates all projection candidates with true intersections.
It is not yet an exact arrangement engine and is not used as an automatic
fallback from the curve-native sweep.

The independent SymPy validation script computes resultants by a separate
CAS and verifies exact proportional coefficients, total distinct root
counts and each cell count on 35 curve pairs. See
https://doc.cgal.org/latest/Arrangement_on_surface_2/index.html for the
related exact/filtered algebraic arrangement design, and
https://docs.rs/kurbo/latest/kurbo/fn.stroke.html for the stroke primitive.

## Outline chaining

Both Boolean backends now return outline_chains in addition to the
unchanged atomic edges. The graph is keyed by exact integer endpoints
for grid geometry or by the sweep's exact represented floating endpoints
for curve geometry. A chain continues through a degree-two vertex only
if both incident edges share RGB paint. Every other vertex terminates a
chain. Remaining cycles are visited once. Reversed cubic segments reverse
both their segment order and their control points. Every original edge
belongs to exactly one chain; no geometric simplification is performed.
Grid closed chains repeat their first point as their last.

The independent comparison against 12 eligible integral Illustrator
Outline cases matches 11/12 complete chain partitions, ignoring
direction, collinear subdivisions and output ordering. The remaining
two-operand unpainted fixture produces three predicted chains versus
two observed. This is the known edge-ownership discrepancy, not a
proven failure of chain tracing. Exact Illustrator output ordering,
direction and unpainted-edge rules remain unresolved.

## Adobe coordinate materialization

The existing immutable observations expose a sign asymmetry. A new
post-hoc candidate rounds negative coordinates upward on the 2^-14
point grid and nonnegative coordinates to nearest (ties toward +infinity).
It reproduces both left and right bounds of all 48 wide-overlap cases.
The earlier 24-case phase holdout now has 24/24 matching path counts,
compared with 20/24 for nearest alone. The original phase family instead
scores 109/120 versus 110/120 for nearest, ties 44/48 versus 42/48,
and magnitude 33/36 versus 36/36. These are retrospective comparisons;
17 cases across the three topology families have observed zero-area
one-path results. Path count is not a complete geometric certificate.
This sign hypothesis is deliberately not installed as a production
quantizer. The per-case report and competing models remain inspectable.

## Language APIs and verification

TypeScript: initialize the WASM module and pass it to createGeometryEngine;
call slice, expandStroke, isolate or algebraicProject. Python:
execute_geometry(action, request, executable=path) uses the same native
contract with an explicit process timeout. Rust exposes geometry and
algebraic modules and boolean::slice.

Reproduce with:

    cargo test --locked
    cargo clippy --locked --all-targets -- -D warnings
    cargo build --release --locked
    npm ci --prefix typescript
    npm run build --prefix typescript
    wasm-pack build --target nodejs --out-dir wasm/pkg --release
    node tools/geometry-parity.mjs
    python -m pip install sympy==1.14.0
    python tools/verify-algebraic.py
    python tools/study-outline-chains.py --check
    node tools/study-materialization.mjs --check

The Windows x64 and Ubuntu/WSL x64 native suites pass 27 tests each,
including the existing randomized rectangle invariants. Both release
builds and the optimized WASM build pass. All 24 geometry-action parity
fixtures, 70 independent exact algebraic comparisons, 406 Boolean
parity fixtures and 222 existing numerical kernel fixtures pass.
The original 996 live observations remain unchanged. No new live runs
are claimed by this engineering cycle. macOS and hosted CI are not yet
verified; the three-OS CI template requires activation by a workflow-
authorized GitHub account.