# Mathematical studies

The [geometry extension study](../../docs/GEOMETRY_ENGINE.md) adds exact
rational projection and transverse root certificates, open slicing, stroke
normalization, complete chain-partition comparison and a retrospective
sign-dependent materialization hypothesis. See the new
[Outline chain results](../data/outline-chain-study.json) and
[materialization results](../data/materialization-study.json).

The original dataset (892 runs, 868 distinct fixtures) remains unchanged. The supplementary dataset contains 104 new runs, all distinct, in six completed scratch-document batches. Both use Illustrator 31.0.1 and live effect expansion. Total: 996 executions, 972 distinct fixtures.

| Study | Evidence and implementation |
|---|---|
| [I. Cubic approximation, conditioning and reconstruction](01-cubic-numerics.md) | [Contact score](../data/model-score.json), [numerical studies](../data/numerical-studies.json) |
| [II. Arrangement algebra and all ten operations](02-arrangement-algebra.md) | [Exact orthogonal oracle](orthogonal_oracle.py), [case-level scores](../data/orthogonal-score.json) |
| [III. Numeric representation and experimental identifiability](03-representation.md) | [Rounding comparisons](../data/numerical-studies.json), [original measurements](../data/observations.jsonl) |
| [IV. Verification and remaining hypotheses](04-verification.md) | [Supplementary fixtures](../collection/arrangement-fixtures.mjs), [supplementary observations](../data/arrangement-observations.jsonl) |

Recompute:

    npm ci --prefix typescript
    npm run build --prefix typescript
    node tools/score.mjs --check
    python research/studies/orthogonal_oracle.py --check
    node tools/study-numerics.mjs --check

The Python oracle is an independent research implementation of the ten selection policies on integral rectilinear contours. It is not a general curved-path Boolean API. The Rust/WASM/TypeScript/Python numerical kernel remains the cubic contact and reconstruction model.

The manuscripts distinguish theorems from hypotheses. A numerical score is not a proof of Adobe's private implementation, and a geometric approximation bound does not imply topological equivalence.