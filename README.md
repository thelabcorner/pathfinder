<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="assets/pathfinder-still.svg">
    <img src="assets/pathfinder.svg" alt="Pathfinder. The Statue of Liberty rotates in three dimensions, splits along an oblique plane, dissolves into spatially dispersed grains and reassembles." width="100%">
  </picture>
</p>

An experimental reconstruction of the numerical behavior of Adobe Illustrator's Pathfinder, and an independently implemented geometry library for polygonal and cubic Boolean operations, with direct SVG document input and output.

**996 live executions · 972 distinct fixtures.** The experiments record anchors, handles, contour hierarchy, winding, area and appearance before and after live Pathfinder effects are expanded in Illustrator 31.0.1 (build 8R). No Adobe source code was used.

[Research](#research) · [Operations](#operations) · [SVG](#svg-geometry) · [Mathematics](#mathematics) · [Usage](#usage) · [Verification](#verification) · [MIT](LICENSE)

## Interactive studio

[Open Pathfinder Studio](https://thelabcorner.github.io/pathfinder/) — a browser-based vector geometry workbench with all ten Boolean operations, SVG appearance profiles, editable specimens and numerical laboratories powered by the Rust/WASM engine. [Studio source and build instructions](apps/studio/README.md).

## Operations

The inferred numerical compatibility kernel and the two Boolean engines are separate contracts. The former approximates observed Illustrator contact behavior; the latter implement regularized geometric sets. Empty mathematical results are returned as empty, even where the measured Illustrator route retains input artwork.

| Operation | Region selection | Grid | Curve-native |
|---|---|---|---|
| Unite | Any operand | Yes | Experimental |
| Minus Front | Backmost minus all others | Yes | Experimental |
| Intersect | All operands | Yes | Experimental |
| Exclude | Odd membership parity | Yes | Experimental |
| Divide | Connected faces by membership | Yes | Experimental |
| Trim | Visible painted ownership | Yes | Experimental |
| Merge | Visible equal RGB regions | Yes | Experimental |
| Crop | Underlying painted ownership inside frontmost | Yes | Experimental |
| Outline | Painted incident edges and chains | Experimental | Experimental |
| Minus Back | Frontmost minus all others | Yes | Experimental |

The [grid engine](docs/BOOLEAN_ENGINE.md) uses integer overlay, independent nonzero/even-odd winding rules, compound contours, and explicit opt-in to cubic linearization. The curve-native engine builds one tagged sweep topology and extracts cubic output. Both accept up to 16 operands.

[Geometry extensions](docs/GEOMETRY_ENGINE.md) add finite open-path slicing, constant-width stroke expansion (caps, joins, dashes and optional nonzero regularization), exact rational intersection projection and transverse contact certificates. Outline returns atomic edges and lossless chains. Complex appearance, singular contacts, open cutters integrated into multi-operand operations, and complete Adobe parity remain outside the supported profile.

## Research

The original 892 executions and the supplementary 104 have independent SHA-256 manifests. Numerical comparisons are conditional on the stated eligibility; repeated operations on identical geometry are not independent observations.

| Study | Principal result |
|---|---|
| [Cubic numerics](research/studies/01-cubic-numerics.md) | 218 isolated curve/line contacts: chord-model RMSE 0.00003948 pt; 211 within the diagonal candidate grid increment. All 36 prospective transition probes meet that tolerance. |
| [Curve/curve contacts](research/data/numerical-studies.json) | 50 matched contacts from 43 operations: chord RMSE 0.00032628 pt versus 0.14940030 pt for locally refined intersections. |
| [Handle reconstruction](research/data/numerical-studies.json) | 200 eligible controls: translating a handle with the observed anchor improves RMSE from 0.00969467 to 0.00006910 pt. |
| [Signed cubic area](research/data/numerical-studies.json) | 1,441 closed output paths; opposite-sign Green integral residual RMSE 1.33e-10 pt². |
| [Arrangement algebra](research/studies/02-arrangement-algebra.md) | 179 eligible orthogonal fixtures. 149/167 filled operations match predicted coverage and paint; 18 mathematically empty cases retain source appearance. |
| [Numerical representation](research/studies/03-representation.md) | Universal nearest-grid model fails translated and fractional-origin probes. |
| [Algebraic contacts](docs/GEOMETRY_ENGINE.md#exact-algebraic-contact-analysis) | 70 independent exact SymPy resultant/root-count comparisons; transverse existence and uniqueness certificates. |
| [Open slicing](docs/GEOMETRY_ENGINE.md#finite-centerline-slicing) | Both measured regions of an open Divide fixture reproduced within 0.004 pt², conserving grid area. |
| [Stroke expansion](docs/GEOMETRY_ENGINE.md#stroke-expansion) | Analytic cap and dash tests; rectangular stroke raw algebraic area 4100 pt², regularized filled area 4000 pt². |
| [Outline chains](research/data/outline-chain-study.json) | 11/12 matching undirected chain partitions, ignoring collinear subdivisions and ordering; one unpainted-edge discrepancy. |
| [Materialization](research/data/materialization-study.json) | Sign-dependent rounding fits both bounds of 48/48 wide-overlap cases, but fails some phase and magnitude probes. |
| [Verification](research/studies/04-verification.md) | Proof obligations, competing hypotheses and remaining experiments. |

The [collection method](research/METHOD.md), [fixtures](research/collection/), [observations and scores](research/data/), and [reproduction scripts](tools/) are included.

## Mathematics

### Cubic approximation and precision

For control points P0 through P3, the Bernstein representation is

![Cubic Bernstein polynomial](assets/math/bernstein.svg)

Code: [Evaluation (`evaluate`, De Casteljau)](src/lib.rs#L73-L84).

Define the second differences:

![Second differences of four cubic controls](assets/math/second-difference.svg)

Code: [Second-difference computation (`depth`)](src/lib.rs#L49-L71).

The maximum infinity-norm second derivative is six times the maximum second-difference norm M. On an interval of width h the linear interpolant L satisfies

![Global infinity-norm interpolation error bound](assets/math/bound.svg)

Code: [Dyadic bound and linearization (`flat_depth`)](src/boolean.rs#L189-L207).

The observed default-precision transition lies between 0.037840 and 0.037843 pt in M. At nominal precision p microns, an upward-quantized threshold is a candidate model:

![Candidate quantum and precision threshold](assets/math/precision.svg)

Code: [Candidate precision threshold (`threshold`)](src/lib.rs#L43-L48).

![Sufficient uniform dyadic subdivision depth](assets/math/depth.svg)

Code: [Subdivision depth (`depth`)](src/lib.rs#L49-L71).

For M = 0 the sufficient depth is zero. A sufficient bound need not yield the smallest tessellation that meets the actual error. Canonical line cubics require special treatment because their locus is straight but their parameterization is nonlinear.

For a power-basis cubic a + bt + ct² + dt³, uniform sampling can use forward differences:

![First, second and third forward differences](assets/math/forward-difference.svg)

Code: [Reference recurrence](tools/equation-references.mjs) · [Production sampler (De Casteljau instead)](src/lib.rs#L73-L90).

Repeated additions advance the sample and differences in order. This is an alternative computational mechanism, not evidence that Illustrator uses it.

### Contact conditioning and tangent-preserving reconstruction

Given chords p + su and r + tv, transverse contact parameters follow from cross products:

![Chord intersection parameters](assets/math/chord-contact.svg)

Code: [Chord intersection (`intersections`)](src/lib.rs#L132-L203).

Interpolating the original dyadic parameter addresses gives a candidate contact. The two input approximation bounds give a bound on the original-curve residual:

![Sum of input chord approximation bounds limits residual](assets/math/contact-residual.svg)

Code: [Original-curve residual measurement](src/lib.rs#L180-L193).

Residual is not distance to a true intersection. For A(t) - B(u) = 0, the Jacobian becomes ill-conditioned when tangents approach parallelism:

![Contact Jacobian and determinant magnitude](assets/math/conditioning.svg)

Code: [Newton comparison and tangent-angle check (`refine`)](tools/study-numerics.mjs#L22-L36).

Newton refinement can improve mathematical accuracy while worsening compatibility with Illustrator's measured chord locations. The 50 matched curve/curve contacts are conditional on association with isolated output anchors and successful local refinement, not a test of complete root discovery.

Following De Casteljau subdivision, translate the contact-adjacent handle by the anchor displacement:

![Tangent-preserving handle correction](assets/math/handle.svg)

Code: [Tangent-preserving reconstruction (`reconstruct`)](src/lib.rs#L205-L238).

For endpoint corrections at both ends, the Bernstein weights form a convex combination of the endpoint displacements. The entire cubic satisfies

![Maximum reconstructed curve displacement bounded by the maximum endpoint correction](assets/math/correction-bound.svg)

Code: [Both endpoint corrections (`reconstruct`)](src/lib.rs#L205-L238).

Endpoint derivatives are preserved, not the entire original locus or curvature. The 200-handle comparison uses observed anchor positions and tests reconstruction conditional on the contact.

### Arrangements, winding and area

Each open face carries a winding vector indexed by operand. Across a directed edge the difference of incident face windings equals the signed source multiplicity. Starting from the unbounded face, the winding vector determines membership using each operand's fill rule.

![Winding propagation and membership](assets/math/winding.svg)

Code: [Tagged winding vectors and membership](src/curves.rs#L90-L143) · [Independent winding oracle](research/studies/orthogonal_oracle.py#L38-L47).

For a planar embedded graph with C connected components and the unbounded face included,

![Euler characteristic](assets/math/euler.svg)

Code: [Euler reference check (graph fixture)](tools/equation-references.mjs) · [Sweep topology construction](src/curves.rs#L308-L454) (not a runtime Euler certificate).

Select open faces and extract boundaries between retained and non-retained regions. Divide distinguishes full membership masks; Trim and Crop distinguish visible ownership; Merge coalesces equal RGB regions. A hole contributes to its compound operand's winding, not a separate paint object. Outline selects edges rather than faces. The [exact finite-cell oracle](research/studies/orthogonal_oracle.py) evaluates these policies independently of the floating curve solver.

Green's theorem gives signed area directly from closed cubic power-basis coefficients C_i.

![Green integral for cubic signed area](assets/math/green-area.svg)

Code: [Independent cubic Green integral (`cubicArea`)](tools/study-numerics.mjs#L110-L115) · [Runtime local-origin area](src/curves.rs#L283-L296).

The captured coordinate convention gives the opposite sign. A local origin reduces cancellation. Algebraic area is not generally filled area for self-intersecting contours. Regularized sets obey

![Area identities for union, intersection and symmetric difference](assets/math/area-identities.svg)

Code: [Randomized set identities](tests/boolean.rs#L186-L212) · [Curved area identity verification](tools/verify-boolean.py#L158-L161).

The grid backend returns exact integer twice-area as a decimal string. For grid size g in points:

![Grid shoelace area and conversion to document units](assets/math/grid-area.svg)

Code: [Integer shoelace (`area2`)](src/boolean.rs#L351-L356) · [Grid region emission](src/boolean.rs#L548-L569).

Exact output area arithmetic does not establish exact unquantized topology; constructed intersections can be snapped.

### Algebraic contact certificates

Eliminate u from the paired cubic equations using a Sylvester determinant over exact rational polynomials, and symmetrically eliminate t:

![Resultant eliminating the second curve parameter](assets/math/resultant.svg)

Code: [Exact polynomial Sylvester determinant (`resultant`)](src/algebraic.rs#L119-L153) · [Independent CAS validation](tools/verify-algebraic.py).

Square-free reduction and Sturm sequences count distinct real roots:

![Square-free polynomial and Sturm recurrence](assets/math/sturm.svg)

Code: [Square-free reduction and Sturm recurrence (`sturm`)](src/algebraic.rs#L163-L184).

![Exact half-open interval root count](assets/math/root-count.svg)

Code: [Sign variation and dyadic root cells](src/algebraic.rs#L185-L245).

A root at the left domain boundary is represented separately. Projection roots can have complex partners or partners outside the other parameter domain. Exact dyadic Bernstein hulls filter candidate pairs. For the left half of a cubic, multiply the control points by eight to retain integer arithmetic:

![Exact scaled De Casteljau subdivision](assets/math/dyadic-hull.svg)

Code: [Exact scaled subdivision (`halves`)](src/geometry.rs#L301-L321) · [Root-cell control hull](src/algebraic.rs#L246-L259).

At depth 24 and absolute integer coordinates at most one million, scaled controls fit signed i128. Disjoint hulls exclude real intersections; surviving boxes alone do not establish existence.

Precondition the function A - B using the sign-adjusted adjugate of its midpoint Jacobian. Exact Bernstein control signs on the local rectangle certify the Poincaré–Miranda boundary conditions for the transformed map g:

![Opposite-face sign inequalities for existence](assets/math/miranda.svg)

Code: [Exact Bernstein face-sign checks (`certify`)](src/algebraic.rs#L260-L309).

Strict lower-face inequalities respect the half-open Sturm cells. For uniqueness, derivative Bernstein controls bound the transformed Jacobian G throughout the rectangle:

![Strict positive diagonal dominance of the transformed Jacobian](assets/math/jacobian.svg)

Code: [Diagonal-dominance certificate (`certify`)](src/algebraic.rs#L260-L309).

The average Jacobian along any segment between two parameter points inherits strict diagonal dominance and is nonsingular. Consequently two distinct points cannot have equal function values. Together the tests certify exactly one real intersection in an accepted pair. Other pairs remain unresolved; zero resultants, singular contacts and common components are not silently converted to point intersections.

See the [proof and implementation details](docs/GEOMETRY_ENGINE.md#exact-algebraic-contact-analysis).

### Open cutters, stroke geometry and Outline

A finite open centerline partitions the normalized subject only where it separates a region. It is not implicitly closed and has no stroke width. A dangling internal cutter need not divide a face. Before and after grid area expose intersection-snapping drift.

Stroke dash admission uses the control polygon length as an upper bound on cubic arc length:

![Cubic arc length bounded by control polygon length](assets/math/stroke-length.svg)

Code: [Dash admission and control polygon length](src/geometry.rs#L101-L149).

For a straight centerline of length L and width w, ideal cap areas are

![Analytic butt, square and round cap areas](assets/math/stroke-cap.svg)

Code: [Analytic cap-area regression tests](tests/geometry.rs#L83-L115).

The stroke fitter's tolerance is not a global certified Hausdorff bound; upstream round arcs have a separate approximation tolerance. Raw outlines can self-overlap, so nonzero regularization is explicit.

Outline traces every atomic edge once. A chain continues through a degree-two vertex only when both incident edges have equal RGB paint. Other vertices terminate chains. Cycle direction, start point and ordering are not certified against Adobe. The remaining unpainted fixture concerns edge ownership.

### Coordinate materialization

A staged representation is plausible because binary32 coordinate spacing increases at powers of two:

![Binary32 spacing as a function of normal exponent](assets/math/binary32.svg)

Code: [Binary32 reference spacing check](tools/equation-references.mjs) · [Rounding-order study](tools/study-numerics.mjs#L94-L108).

The retrospective sign-dependent hypothesis is

![Negative coordinates round upward; nonnegative coordinates round to nearest with ties toward positive infinity](assets/math/materialization.svg)

Code: [Competing quantizers (research only)](tools/study-materialization.mjs#L11-L17).

| Family | Nearest | Sign-dependent |
|---|---:|---:|
| Wide-overlap coordinates | 36/48 | 48/48 |
| Earlier phase holdout | 20/24 | 24/24 |
| Tie cases | 42/48 | 44/48 |
| Phase cases | 110/120 | 109/120 |
| Magnitude cases | 36/36 | 33/36 |

The earlier holdout is retrospective for the new model. One-path zero-area materializations are distinguished from mathematically empty geometry and retained inputs. This candidate is deliberately not installed as a production quantizer.

## Usage

The source-distributed Rust crate is the canonical Boolean and geometry implementation. TypeScript/WASM and Python's native-process adapter use the same contract. The independent numerical contact kernels remain available in Rust, TypeScript and Python.

```sh
cargo build --release --locked
npm ci --prefix typescript
npm run build --prefix typescript
python -m pip install -e ./python
wasm-pack build --target nodejs --out-dir wasm/pkg --release
```

### SVG geometry

Pathfinder accepts SVG XML directly and returns SVG output through Rust, the native CLI, WASM, TypeScript and Python. Both the integer-grid and experimental curve-native Boolean kernels are available. See the [complete SVG compatibility profile](docs/SVG_ENGINE.md).

| Mode | Request options | Geometry and appearance |
|---|---|---|
| Strict | Default | Double-precision paths, primitives, compound contours, winding and solid fills |
| Document | `document: true` | Static CSS, internal references, viewports, stroke expansion (including supported non-scaling strokes), destructive clipping, opaque gradients and supplied-font text outlines |
| Retained appearance | `document: true, retain_appearance: true` | Preserves the normalized source scene, including patterns, partial opacity, masks, supported filters and embedded raster/SVG images, inside computed vector clipping geometry |

Strict and document mode support all ten operation policies within their respective profiles. Retained appearance supports Union, Intersection, Minus Front, Minus Back and Exclude. Its Boolean geometry is geometric coverage, not pixel-alpha topology; images contribute transformed rectangular coverage and filter spill outside the selected set is clipped. No whole-document rasterization occurs.

Direct SVG-to-SVG CLI (POSIX shell or cmd.exe):

```sh
pathfinder --svg-xml union curves 0.000001 < input.svg > output.svg
pathfinder --svg-document union grid 0.001 < input.svg > output.svg
pathfinder --svg-appearance intersection grid 0.001 < input.svg > output.svg
```

TypeScript / WASM, with an initialized Pathfinder WASM module:

```ts
import { createSvgEngine } from "./typescript/dist/index.js";

const result = createSvgEngine(wasm)({
  svg: inputSvg,
  document: true,
  retain_appearance: true,
  operation: "intersection",
  backend: "curves",
  epsilon: 1e-6
});

console.log(result.svg);
```

Python, using the native executable:

```python
from pathfinder_research import execute_svg

result = execute_svg({
    "svg": input_svg,
    "document": True,
    "retain_appearance": True,
    "operation": "intersection",
    "backend": "grid",
    "curve_tolerance": 0.001,
}, executable="target/release/pathfinder")
```

For JSON requests on standard input, use `pathfinder --svg`. The Rust API is `svg::execute`; the WASM entry point is `svg_wasm`. The response contains SVG and backend geometry, with paint definitions or retained appearance semantics where applicable.

**Implementation:** [SVG adapter and serialization](src/svg.rs) · [Document normalization, paints and appearance](src/svg_document.rs) · [Native CLI](src/bin/pathfinder.rs) · [TypeScript SDK](typescript/src/boolean.ts) · [Python SDK](python/src/pathfinder_research/boolean.py) · [SVG tests](tests/svg.rs) · [Document tests](tests/svg_document.rs) · [Cross-runtime parity](tools/svg-parity.mjs).

**Limits:** document normalization uses f32 input coordinates before f64 geometry computation; the strict adapter retains f64 input. Full SVG 2 CSS and browser pixel equivalence are not certified. Non-scaling strokes in referenced definitions and use/marker combinations are restricted. External resources, scripts and animation are outside the supported profile. See [SVG engine documentation](docs/SVG_ENGINE.md) for exact semantics, budgets and unsupported features.

### Boolean geometry

Pass this JSON on standard input to the native executable with --boolean:

```json
{
  "operation": "divide",
  "grid_size": 0.000001,
  "operands": [
    {
      "fill": [220, 30, 50],
      "contours": [{"kind": "polygon", "points": [[0,0],[100,0],[100,100],[0,100]]}]
    },
    {
      "fill": [25, 100, 230],
      "contours": [{"kind": "polygon", "points": [[50,25],[150,25],[150,125],[50,125]]}]
    }
  ]
}
```

For curve-native output use --curves, remove grid_size and specify epsilon. Cubic contours contain continuous, explicitly closed [P0,P1,P2,P3] segments; grid cubic inputs require explicit curve_tolerance. See [Boolean engine](docs/BOOLEAN_ENGINE.md) for the complete contract, limits and coordinate conversion.

TypeScript, with the initialized WASM module:

```ts
import { createBooleanEngine, createCurveEngine, createGeometryEngine }
  from "./typescript/dist/index.js";

const grid = createBooleanEngine(wasm);
const curves = createCurveEngine(wasm);
const geometry = createGeometryEngine(wasm);
const result = grid(request);
```

Python, with an explicitly supplied native binary:

```python
from pathfinder_research import execute_boolean, execute_curves, execute_geometry

result = execute_boolean(request, executable="target/release/pathfinder")
```

On Windows use the executable's .exe suffix. The --geometry CLI accepts tagged requests: slice, expandStroke, isolate and algebraicProject. See [Geometry extensions](docs/GEOMETRY_ENGINE.md) for complete examples.

### Numerical compatibility kernel

```rust
use pathfinder_research::{intersections, reconstruct};

let a = [[0.,0.], [0.,100.], [100.,100.], [100.,0.]];
let b = [[25.,-5.], [25.,-5.], [25.,80.], [25.,80.]];
let result = intersections(&a, &b, 10.0).unwrap();
let hit = &result.contacts[0];
let segment = reconstruct(&a, hit.a, 1.0, hit.point, a[3]).unwrap();
```

```ts
import { intersections } from "./typescript/dist/index.js";
const result = intersections(
  [[0,0], [0,100], [100,100], [100,0]],
  [[25,-5], [25,-5], [25,80], [25,80]]
);
```

```python
from pathfinder_research import intersections

result = intersections(
    [(0,0), (0,100), (100,100), (100,0)],
    [(25,-5), (25,-5), (25,80), (25,80)],
)
```

The no-argument native CLI and analyze_wasm take a contact request containing a, b and precision. Results report chord contacts and original-curve residuals; ambiguous or excessive-work cases are explicit.

## Verification

| Check | Recorded result |
|---|---:|
| Native Windows x64 / Ubuntu WSL x64 (original geometry baseline) | 27 tests each |
| Current SVG-expanded Windows Rust suite | 48 test functions passed; font fixture is conditional |
| SVG CLI / WASM / TypeScript parity | 52 cases passed |
| Original contact parity | 222 fixtures |
| Grid Boolean parity | 203 fixtures |
| Curve-native Boolean parity | 203 fixtures |
| Geometry action parity | 24 fixtures |
| Independent exact-cell reference | 179 per backend |
| Exact CAS comparisons | 70 |
| Randomized rectangle identity checks | 4,000 |
| Warning-denying Clippy / release WASM | Passed |

The engineering tests do not add to the 996 live Illustrator observations. The original Windows and Linux suites passed separately; the expanded SVG suite and parity results above were verified on Windows. Direct native-to-native parity, expanded Linux/macOS certification and browser appearance equivalence remain outstanding. Hosted GitHub Actions activation requires workflow authorization.

```sh
cargo fmt --all -- --check
cargo clippy --locked --all-targets -- -D warnings
cargo test --locked
cargo build --release --locked
npm test --prefix typescript
python -m unittest discover -s python/tests
wasm-pack build --target nodejs --out-dir wasm/pkg --release
node tools/parity.mjs
node tools/boolean-parity.mjs
node tools/geometry-parity.mjs
node tools/svg-parity.mjs
python -m pip install sympy==1.14.0
python tools/verify-algebraic.py
node tools/score.mjs --check
python research/studies/orthogonal_oracle.py --check
node tools/study-numerics.mjs --check
python tools/study-outline-chains.py --check
node tools/study-materialization.mjs --check
```

The [three-platform CI template](ci/github-actions.yml) contains these checks. The [benchmark](examples/benchmark_boolean.rs) measures in-process release geometry without JSON or process startup; recorded measurements are in the [Boolean engine documentation](docs/BOOLEAN_ENGINE.md).

## Artwork and equation sources

The header reuses the original [SIEVE Liberty study](https://github.com/thelabcorner/SIEVE), derived from **Statue of Liberty 3D Scan** by metron3d ([source](https://doi.org/10.5281/zenodo.10355435), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)). Adaptations: display-resolution mesh clustering, world-space triangle clipping, planar section shading, rigid-body transforms, depth-tested projection and spatial grain dissolution.

The mesh surface S is clipped by complementary oblique half-spaces before projection. The pieces rotate independently during a complete 360-degree orbit. Exposed cut faces use the projected plane-intersection segments. This is an offline visualization renderer, not a certified watertight solid Boolean algorithm or an invocation of the 2D Pathfinder kernel.

![Complementary 45-degree mesh-space half-spaces](assets/math/fracture.svg)

Code: [Mesh-space clipping and fracture construction](tools/liberty-fracture.mjs#L65-L85) · [3D projection and cross-section renderer](tools/liberty-fracture.mjs#L97-L169).

[SIEVE](https://github.com/thelabcorner/SIEVE) encodes the sampled, depth-tested 3D lighting field into native SVG motion with deterministic blue-noise ranks. The header is an SVG image, not a live interactive 3D engine. A separate static SVG provides the reduced-motion picture source. Rebuild with node tools/build-hero.mjs after building SIEVE and placing the original GLB in its cache (or setting LIBERTY_GLB). The source hash is recorded in [provenance](assets/hero-provenance.json); [browser evidence](assets/hero-browser-verification.json) verifies the sampled loop.

All displayed equations are standalone SVGs generated by LaTeX and dvisvgm, with matching TeX sources in [assets/math](assets/math/). Rebuild with `python tools/render-equations.py` and validate links and path-only equation artwork with `python tools/verify-readme.py`. No external equation service is required.

Jackson Cummings · Independent applied research · [MIT](LICENSE) (code; Liberty-derived artwork retains CC BY 4.0 attribution).
