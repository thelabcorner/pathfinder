<p align="center"><img src="assets/pathfinder.svg" alt="Pathfinder. Four Boolean operations on overlapping cubic contours, revealed through a monochrome halftone sampling sweep." width="100%"></p>

<p align="center">
  <a href="LICENSE"><img alt="MIT" src="https://img.shields.io/badge/license-MIT-27272a"></a>
</p>

A black-box study of Adobe Illustrator's Pathfinder geometry, with a numerical contact kernel and executable closed-path Boolean operations in Rust, WebAssembly, TypeScript and Python.

The [Boolean engine](docs/BOOLEAN_ENGINE.md) implements all ten operation policies through two explicit backends: bounded integer-grid overlay and an experimental curve-native tagged sweep. The [geometry extensions](docs/GEOMETRY_ENGINE.md) add finite open-path slicing, constant-width stroke expansion, exact rational intersection projection with transverse certificates, and lossless Outline chaining. These are independent of the inferred Adobe compatibility kernel. Both Boolean backends return mathematically empty results as empty; Outline ownership and Adobe-specific materialization remain hypotheses.

## Observations

The corpus contains 996 executions of 972 distinct synthetic fixtures in Illustrator 31.0.1 (build 8R). The original 892 executions and the supplementary 104 executions are stored separately, with independent checksums. The experiments used the live Pathfinder effect followed by expansion. The input and output anchors, handles, contour hierarchy and appearance were recorded. [Measurements and batch metadata](research/data/) are included.

For isolated cubic/line intersections, a uniform dyadic subdivision model explains the measured coordinates with an RMSE of 0.00003948 pt across 218 contacts. Of these, 211 fall within one diagonal increment of the candidate 1/16384 pt coordinate lattice. The 36 fixtures designed around a prospective quantized precision transition all meet that tolerance. One contact near the closing chord was excluded from the scoring set. See the [recomputed results](research/data/model-score.json) and [scoring code](tools/score.mjs).

## Mathematical studies

The [research series](research/studies/) develops the interpolation bound, curve contact conditioning, tangent-preserving cubic reconstruction, planar arrangement and winding algebra, all ten operation policies, and competing numerical representation hypotheses.

The supplementary experiment crosses eight integral rectilinear configurations with all ten operations and adds 24 curve-pair cases. An independent [integer-cell oracle](research/studies/orthogonal_oracle.py) compares coverage, paint, connected partitions and outline edges on 179 eligible cases. Of 167 filled-operation cases, 149 match the predicted coverage and paint; the remaining 18 retain the source appearance where the mathematical result would be empty. Neither tested Outline rule explains every case. A revised Crop partition rule matches all 12 eligible cases, but was derived after inspecting the data.

The [numerical study](research/data/numerical-studies.json) compares chord contacts with locally refined curve intersections, evaluates 200 contact-handle reconstructions and independently integrates the signed area of 1,441 captured closed paths. These are conditional comparisons, not a certificate for unrestricted Illustrator parity.

Recompute the studies after building the TypeScript package:

    node tools/score.mjs --check
    python research/studies/orthogonal_oracle.py --check
    node tools/study-numerics.mjs --check

## Numerical model

For a cubic with control points P0 through P3, define the second differences:

![D0 = P0 − 2P1 + P2; D1 = P1 − 2P2 + P3](assets/math/second-difference.svg)

The linear interpolation error bound on a parameter interval of width h is:

![The infinity norm of B minus L is at most h squared over eight times the maximum second derivative norm, equal to three quarters M h squared](assets/math/bound.svg)

The observed transition near the documented nominal precision of 10 microns is consistent with an upward-quantized precision. Here p is in microns, and the threshold is in points.

![q = 2 to the minus 14; tau(p) = 4q/3 times ceiling(72p / (25400q))](assets/math/precision.svg)

A global bound on the second differences determines the number of uniform dyadic subdivisions:

![M is the maximum infinity norm of D0 and D1; n is the maximum of zero and ceiling(log base four of M divided by tau)](assets/math/depth.svg)

The model intersects the resulting chords, recovers the parameter on each original curve, and reconstructs its cubic subinterval by De Casteljau subdivision. Translating the control handle by the endpoint displacement preserves its local tangent vector:

![H prime = H + I minus B(t)](assets/math/handle.svg)

The final coordinate materialization rule remains unresolved. The library returns unquantized chord contacts and original-curve residuals. The precision parameter is a model parameter; measurements at non-default Illustrator precision settings remain outstanding.

## Use

Rust:

```rust
use pathfinder_research::{intersections, reconstruct};

let a = [[0.,0.], [0.,100.], [100.,100.], [100.,0.]];
let b = [[25.,-5.], [25.,-5.], [25.,80.], [25.,80.]];
let result = intersections(&a, &b, 10.0).unwrap();
let hit = &result.contacts[0];
let segment = reconstruct(&a, hit.a, 1.0, hit.point, a[3]).unwrap();
```

TypeScript:

```ts
import { intersections } from "./typescript/dist/index.js";
const result = intersections(
  [[0,0], [0,100], [100,100], [100,0]],
  [[25,-5], [25,-5], [25,80], [25,80]]
);
```

Python:

```python
from pathfinder_research import intersections
result = intersections(
    [(0,0), (0,100), (100,100), (100,0)],
    [(25,-5), (25,-5), (25,80), (25,80)],
)
```

Build and reproduce from a checkout:

```sh
cargo test --locked
cargo build --release --locked
npm ci --prefix typescript
npm test --prefix typescript
python -m pip install -e ./python
python -m unittest discover -s python/tests
wasm-pack build --target nodejs --out-dir wasm/pkg --release
node tools/parity.mjs
node tools/score.mjs
```

The WASM package exposes `analyze_wasm(input: string): string`, accepting the same JSON as the Rust CLI: `{"a":[[0,0],[0,100],[100,100],[100,0]],"b":[[25,-5],[25,-5],[25,80],[25,80]],"precision":10}`. These packages are source-distributed.

The [CI template](ci/github-actions.yml) runs the same checks on Linux. Copy it to `.github/workflows/ci.yml` to enable GitHub Actions.

## Scope

The numerical kernel implements the inferred cubic contact and tangent-preserving reconstruction model. The separate Boolean backends implement closed polygon and cubic operand selection, mixed fill rules, compound regions and solid RGB ownership. The grid backend requires explicit opt-in for cubic linearization; the curve-native backend retains curved output and remains experimental. Separate APIs implement finite open cutters and constant-width stroke expansion. Exact algebraic projection and transverse existence/uniqueness certification are available for bounded integer controls, not a general exact curve arrangement. Complex appearance, unpainted Outline ownership, exact chain ordering and Adobe-specific output rounding are not certified. See the [API and bounds](docs/BOOLEAN_ENGINE.md) and [geometry extensions](docs/GEOMETRY_ENGINE.md).

The full observations cover all ten Pathfinder operations, including topology and paint inheritance. The [research notes](research/METHOD.md) describe the experimental procedure, competing models, and remaining tests. The implementation was written independently from the experimental evidence.

The header uses [PHASOR](https://github.com/thelabcorner/Phasor) for native SVG motion and [SIEVE](https://github.com/thelabcorner/SIEVE) for a reusable blue-noise halftone. The four illustrated regions are computed by Pathfinder's curve-native Boolean backend. Rebuild with `node tools/build-hero.mjs` after building the release binary and the two sibling compiler checkouts; verify with `node tools/verify-hero.mjs`. Equation artwork is generated by LaTeX and dvisvgm; source is in `assets/math/`. Rebuild it with `python tools/render-equations.py` after installing those tools.

Jackson Cummings · Independent applied research · MIT