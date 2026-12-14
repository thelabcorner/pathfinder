# Numerical behavior of Illustrator Pathfinder

The [mathematical study series](studies/) extends the original experiments with 104 new live executions and independent operation-policy, curve-pair, area and representation analyses. The original dataset and its checksum are preserved. The supplementary dataset has its own manifest.

## Method

Synthetic path fixtures were created in disposable Illustrator documents. Two operands were grouped, the named live Pathfinder effect applied, and the result expanded. The collector recorded the authored geometry, captured source geometry, live effect state, and expanded paths. Batches were accepted only when all cases completed and the baseline document count was restored. The public dataset excludes bridge receipts, machine paths, runtime state and target identifiers. It retains synthetic fixture identifiers, source and result geometry, and collection metadata. The collection route is the live effect, not a direct panel or SDK invocation.

## Model selection

The first experiments on aligned rectangles supported a 2^-14 pt lattice. Translated fixtures, half-step ties, rotations and large coordinate offsets falsified universal nearest-grid rounding. The curve study compared local subdivision based on perpendicular control distance, control polygon excess, bounding boxes and finite differences. The global component-wise second-difference model generalized more accurately. A cubic second derivative is a linear interpolation of six times the endpoint second differences. The standard linear interpolation error bound therefore yields a sufficient maximum dyadic interval size. The threshold derived from the nominal SDK precision of 10 microns, rounded upward on the candidate lattice, is 0.037841796875 pt. Independent threshold probes bracketed the transition between 0.037840 and 0.037843 pt.

The scoring script independently isolates the analytic curve/line root, matches its closest observed anchor, excludes contacts close to the baseline, and evaluates the unrounded chord intersection. The 218 contacts in the score are a subset of the 892 executions; they are not 892 independent curve measurements. No parameters are fitted by the public scoring script. The subset includes model-development data and prospective transition tests, so the aggregate score is descriptive, not an entirely held-out evaluation.

## Limits and reproduction

The precision staircase at other requested precision values is a prediction. The current measurements use the default preference. The model describes the observed route and tested geometry; output-coordinate rounding, exact tangency, coincident intervals and general planar arrangement remain open. Near-zero area and empty-result fallback must be distinguished from path count.

Run the scoring and cross-language parity commands in the README. The observations and manifest are checksum-bound. The local export tool accepts a directory of original collection runs. The [collection sources](collection/) include the synthetic fixture definitions and scratch-document capture code. Set COMTOOL_SDK to the absolute path of a compatible COMTool V2 Node SDK index.mjs, then run node research/collection/run.mjs with an exact Illustrator target identifier, fixture family, batch size (1–24), and offset. Raw collection output stays in an ignored local directory; use the export tool to remove machine and bridge metadata before distribution. No Adobe SDK source or application binary is distributed.

References: Adobe's [Pathfinder panel overview](https://helpx.adobe.com/illustrator/desktop/manage-objects/reshape-transform-objects/pathfinder-panel-overview.html). The SDK's AIPathfinder.h documents precision in microns and the default value; the SDK is not redistributed. The global interpolation bound is derived in the README and can be checked directly from the second derivative of a cubic Bernstein polynomial.