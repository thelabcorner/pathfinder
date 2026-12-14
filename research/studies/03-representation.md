# III. Numeric representation and experimental identifiability

## Observed scale versus internal representation

Aligned rectangle gap probes originally supported q=1/16384 pt. The deeper translated and fractional-origin experiments contradicted a universal nearest-grid model: 110/120 phase topology predictions, 20/24 independent phase holdout, 42/48 tie fixtures. These are path-count predictions, not identical topology in every case. At origin near 10000 pt, some one-path intersections have zero area. Treat zero-area materialization as a separate outcome from empty geometry or retained inputs.

Binary32 has a 24-bit significand. For a normal coordinate with magnitude in [2^e,2^(e+1)), its spacing is 2^(e-23) pt. At 512 pt this equals q; at 10000 pt the spacing is 2^-10 pt, sixteen q increments. This motivates a staged model, not a conclusion that Illustrator uses IEEE binary32 at a particular location.

The 48 wide-overlap rounding-order fixtures deliberately vary sign and phase. The public study tests six rounding rules and three orderings (grid, grid then binary32, binary32 then grid) against measured source and output coordinates. Best candidates reproduce only 40/48 (truncation or ceiling after binary32), with maximum discrepancy one q. Nearest after binary32 reproduces 38/48 and nearest grid alone 36/48. Hence none of the tested universal maps is sufficient. The public study retains all predictions and does not select an undocumented rounding rule.

## Noncommuting stages

Quantization Q and floating representation F need not commute: Q(F(x)) can differ from F(Q(x)) when F crosses a grid midpoint or collapses distinct grid positions. Similarly quantization and translation need not commute unless the translation lies on the relevant lattice and arithmetic is exact. A transform-dependent quantizer could use local origin o, Q_o(x)=o+Q(x-o). The same measurements may admit several internal implementations. Identifiability requires tests where the competing models predict different observable values.

The next high-information design uses independent artwork translation, artboard offset and ruler origin, with probes around signed powers of two and half-q values. Source capture and output capture must remain separate. Repeat each test at distinct local origins; test topology before and after materialization if the SDK exposes such evidence.

## Precision staircase

The documented nominal precision is p microns. The candidate threshold is shown in the [precision equation](../../assets/math/precision.svg). The interval containing the observed default threshold is narrow enough to distinguish the upward-quantized model from unrounded epsilon. For non-default p, this equation predicts plateaus of width 25400q/72 microns (about 0.02153 microns), before dyadic discretization. The actual precision parameter must be varied by a version-matched SDK call in a disposable document. Current experiments do not demonstrate this behavior at other p.

## Robustness versus compatibility

A production arrangement should use adaptive/exact predicates for orientation and ordering when ordinary arithmetic cannot resolve a sign. See Shewchuk, [Adaptive Precision Floating-Point Arithmetic and Fast Robust Geometric Predicates](https://www.cs.cmu.edu/~quake/robust.html), 1997. Exact predicates on represented points do not recover information lost by quantization, nor make inexact curve intersections exact. Preserve provenance of input coordinates, parameter intervals, approximation error and quantized output as separate quantities.

The accurate default profile and Illustrator-compatible approximation should remain distinct. Reproducing an observed numerical artifact is a compatibility target, not a mathematical correctness criterion.