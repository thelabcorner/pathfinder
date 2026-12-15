# Boolean engine

See [geometry extensions](GEOMETRY_ENGINE.md) for the separate finite-cutter,
stroke, exact-algebraic and Outline chaining APIs. The closed-path Boolean
contract remains unchanged except for the additional outline_chains output.

Pathfinder has three distinct numerical contracts. Choose explicitly rather than infer a mode from the input.

| Contract | Geometry | Implementation |
|---|---|---|
| Research contact kernel | Original cubic contact and reconstruction candidate | Existing Rust, WASM, TS and Python implementations |
| Grid Boolean engine | Closed polygon contours; optional explicit cubic linearization | Rust/iOverlay 9.2.0 |
| Curve Boolean engine (experimental) | Closed polygon and cubic contours; curved output | Rust/linesweeper 0.5.0 and kurbo 0.13.0 |

The Boolean backends share the operation and operand vocabulary. Both support Unite, Intersect, Minus Front, Minus Back, Exclude, Divide, Trim, Merge, Crop and a candidate Outline extraction. Neither attempts to reproduce the measured Adobe quantizer or empty-result fallback. They return empty geometry for an empty result.

## Input

Back-to-front operand order, with each operand's contours sharing one fill rule and RGB paint (or null for unpainted art). The contours are implicitly closed polygons or explicitly closed continuous cubic loops. The controls of a cubic are [P0,P1,P2,P3]; a line uses [P0,P0,P3,P3]. No stroke expansion, gradients, effects, clipping, open cutters or SVG XML are accepted by this contract. For direct SVG XML input, see the [SVG adapter](SVG_ENGINE.md).

Example JSON for the grid CLI:

```json
{
  "operation": "divide",
  "grid_size": 0.000001,
  "operands": [
    {
      "fill": [220,30,50],
      "winding": "nonZero",
      "contours": [{"kind":"polygon","points":[[0,0],[100,0],[100,100],[0,100]]}]
    },
    {
      "fill": [25,100,230],
      "winding": "evenOdd",
      "contours": [{"kind":"polygon","points":[[50,25],[150,25],[150,125],[50,125]]}]
    }
  ]
}
```

Run `pathfinder --boolean` with that JSON on stdin. Output coordinates are **integer grid units**, not points. Multiply each by `grid_size`. Regions contain one CCW exterior and its CW holes; islands are separate regions. `area2_grid` is a decimal string representing twice the signed region area in grid units squared. Convert to BigInt (JS) or int (Python) for exact grid-area arithmetic. Multiply by grid_size squared and divide by two for document area.

The grid is explicit and uniform across the entire request. Rounding is to nearest, with halfway ties away from zero. This is not the inferred Adobe quantizer. Input features may collapse on the grid; collapsed adjacent vertices are counted and contours with fewer than three distinct vertices are rejected. iOverlay also rounds constructed intersection coordinates. Thus exact integer area of output is not a proof of exact set operations on the unquantized original polygon.

To enable linearization, set `curve_tolerance` and supply a contour `{"kind":"cubic","segments":[...]}`. This uses a dyadic second-difference interpolation bound in the infinity norm, before coordinate snapping. The contour is never silently flattened. The reported geometry is "linearized"; the tolerance bounds input approximation in real arithmetic, not topological equivalence or the complete Boolean error.

For the curve CLI, remove grid_size and curve_tolerance, add `"epsilon":0.000001`, and use `pathfinder --curves`. The result contains document-space cubic segments, with exterior and immediate holes grouped. Quadratic outputs are elevated to cubic; straight outputs use the canonical line representation. `area` is a floating-point signed integral, evaluated around a local origin. Outline returns open segment lists rather than Adobe's exact chain grouping.

The curve sweep's epsilon is a numerical tolerance, not the Adobe SDK precision parameter. The backend uses linesweeper's GoodEnough positioning profile, which can perturb geometry and produce additional subdivisions. The upstream library is beta; this mode is experimental. No exact algebraic intersection or isotopy guarantee is made.

## Architecture

The regularized-set interpretation removes isolated points and edges from filled results. Normalize operands with their own winding rules first. For the grid backend, use integer overlay for the five set operations; for Divide, refine mutually exclusive membership masks and reuse each pair's overlay graph for its inside/outside extractions. For Trim, Merge and Crop, avoid enumerating every membership mask: traverse from front to back, subtract the accumulated painted occlusion, and union equal RGB groups only for Merge. Crop clips each underlying painted operand to the frontmost region before computing visibility. Outline derives atomic collinear intervals from the mask boundaries, uses exact integer line identity and event ordering, and assigns the highest painted incident owner.

The curve backend builds one tagged sweep topology containing a fixed-size winding vector per incident face. A label function selects faces using each operand's own fill rule. Discover only labels actually present on sweep edges. Extract each selected region from the same topology; do not independently re-intersect each pair of curves for each operation. Direct parent/child contour relationships separate holes from nested islands. Outline uses the topology's incident windings and positioned edges. The candidate edge policy deliberately remains marked experimental in both backends.

Both implementations avoid using a floating epsilon as an equivalence relation for integer edge identity. The grid path is deterministic under the tested native/WASM builds. The curve path uses floating output and structural parity with a numerical tolerance.

The overlay dependency is pinned and built without optional multithreading. The curve dependency is pinned and separately invoked, not a hidden fallback. A single native/WASM topology implementation avoids maintaining three divergent Boolean engines. The original research kernel remains independent.

References: [CGAL 2D Arrangements](https://doc.cgal.org/latest/Arrangement_on_surface_2/index.html), [regularized Boolean operations](https://doc.cgal.org/latest/Boolean_set_operations_2/index.html), [iOverlay](https://docs.rs/i_overlay/9.2.0/i_overlay/), [linesweeper](https://docs.rs/linesweeper/0.5.0/linesweeper/), and [Skia PathOps](https://api.skia.org/SkPathOps_8h.html). Dependency licenses are MIT/Apache-compatible; see the upstream crates and Cargo.lock.

## Runtime contracts and limits

Grid: 2–16 operands, 8,192 authored control/vertex slots, 8,192 sampled points, 32,768 output points, 512 regions or mask buckets, absolute document coordinate limit 1e6, grid coordinates at most 2^40, 250,000 bounding-box candidate pairs per overlay, 100 million cumulative squared-edge work units. The last two are conservative admission budgets, not CPU-time guarantees. The curve backend accepts at most 256 source segments, 8,192 sweep edges, 16,384 output segments, 128 labels, and one million edge/label extraction units. Both JSON entrypoints reject inputs larger than 2 MiB, unknown fields, invalid numbers and discontinuous closed cubic loops. No partial results on a returned error.

Use an isolated process or a terminating worker for untrusted jobs. Admission and output budgets cannot interrupt an upstream solver while it is running. A native curve panic is caught when unwinding is enabled; WASM panic=abort can trap. The Python adapter starts an explicit user-supplied executable without a shell and enforces a timeout. It is a process adapter, not an in-process extension. The TS adapter requires the caller to supply an initialized wasm-bindgen module; it performs no network fetch.

## Verification

```sh
cargo fmt --all -- --check
cargo clippy --locked --all-targets -- -D warnings
cargo test --locked
cargo build --release --locked
npm ci --prefix typescript
npm test --prefix typescript
python -m pip install -e ./python
python -m unittest discover -s python/tests
wasm-pack build --target nodejs --out-dir wasm/pkg --release
node tools/parity.mjs
node tools/boolean-parity.mjs
cargo run --release --locked --example benchmark_boolean
```

The grid and curve backend tests include all ten baseline operations, mixed winding holes, nested islands, self-intersecting grid polygons, explicit linearization, true curved output, degenerate inputs, dense-intersection refusal and large-origin area conditioning. The independent cell oracle checks 179 eligible orthogonal corpus fixtures against mathematical selection policies, not Adobe's retained-input fallback. The curved fixture check integrates output cubics independently and verifies area identities across six circle-pair configurations.

The original 996-execution Illustrator corpus and its manifests are unchanged. No new Illustrator observations are claimed by these engineering tests.

## Local verification record

On the Windows x64 development machine (Rust 1.100.0), all 18 native unit/integration tests, five TypeScript tests, four Python tests, and warning-denying Clippy passed. The release WASM build passed. Grid requests matched exactly on 203 native/Python versus TS/WASM fixtures. Curve-native requests matched within the explicit floating tolerance on another 203. Each backend independently passed all 179 eligible exact-cell mathematical policy checks; the 24 circle-pair cases additionally exercise linearization or curved area identities. The original 222 contact-kernel parity cases and all three research reproduction checks passed.

Release-mode in-process timings, 100 warmups and 1,000 samples per workload (milliseconds; no JSON or process startup):

| Workload | Grid p50 / p95 | Curve p50 / p95 |
|---|---:|---:|
| Two rectangles, Unite | 0.0055 / 0.0061 | 0.0145 / 0.0167 |
| Eight rectangles, Divide | 0.2825 / 0.3636 | 0.5907 / 0.7471 |
| Sixteen rectangles, Trim | 0.1239 / 0.1414 | 0.8359 / 1.2800 |
| Two circle cubics, Intersect | 0.0734 / 0.0813 | 0.0609 / 0.0741 |

These are local workload measurements, not performance guarantees or live Illustrator timings. Reproduce with the benchmark example above.

## Release boundary

This is a bounded solid-fill closed-path implementation. Remaining certification work: open-path cutters, stroke expansion, complex appearance, Outline ownership/chain discrepancies, exact general curve intersections, robust pathological-curve termination, tighter multi-overlay snap error bounds, true Adobe materialization compatibility, platform-wide CI and packaging. Do not treat this profile as complete Illustrator replacement.