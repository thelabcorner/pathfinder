# II. Arrangement algebra and all ten Pathfinder operations

## Faces and winding

Let A_i be the regularized filled region of operand i, indexed from back to front. Each connected open face of an arrangement of their boundaries has a constant winding vector w. For a nonzero operand, membership m_i = [w_i != 0]; for even-odd, membership m_i = [w_i mod 2 != 0]. Multiple contours of a compound operand contribute to the same winding coordinate. Treating each contour as an independent filled object destroys holes.

For an oriented halfedge e, its signed multiplicity vector records the oriented source arcs represented by e. With the usual counterclockwise convention, w(left(e)) - w(right(e)) = multiplicity(e). Initialize the unbounded face to zero and propagate through the dual graph. Consistency along every dual cycle is a necessary invariant; failures indicate incorrect intersection, ordering or coincident-edge bundling. A DCEL provides two halfedges per geometric edge, a cyclic vertex ordering, twin and next links, and face incidence. The Euler invariant V-E+F=1+C includes the unbounded face and C connected graph components. These statements are standard planar arrangement facts, not claims about Adobe's internal representation.

See [CGAL's arrangement model](https://doc.cgal.org/latest/Arrangement_on_surface_2/index.html) and [regularized Boolean set operations](https://doc.cgal.org/latest/Boolean_set_operations_2/index.html).

## Operation policies

For an open face, let S be its geometric membership set, T the members with nonempty fill paint, n-1 the frontmost operand, and h(T) the highest index in T. A regularized face selection takes the closure of the union of selected open faces, avoiding isolated point-only or edge-only intersections. The following policies are hypotheses for the tested static solid-fill profile.

| Operation | Selected faces | Partition identity | Candidate paint |
|---|---|---|---|
| Unite | S nonempty | Constant | Frontmost operand |
| Intersect | All operands in S | Constant | Frontmost operand |
| Exclude | Odd cardinality of S | Constant | Frontmost operand |
| Minus Front | S = {0} | Constant | Backmost operand |
| Minus Back | S = {n-1} | Constant | Frontmost operand |
| Divide | T nonempty | Full membership mask S | h(T) |
| Trim | T nonempty | h(T) | h(T), remove strokes |
| Merge | T nonempty | Visible RGB paint | h(T), remove strokes |
| Crop | n-1 in S and T contains an underlying painted operand | Highest painted underlying operand | Highest painted underlying operand, remove strokes |
| Outline | Edge selection, not a face operation | Edge chains | Incident face paint hypothesis |

For face policies, extract precisely the edges across which selection or partition identity changes, oriented with retained region on the left. Build separate boundary cycles for each connected interior component; holes require the opposite orientation. A common arrangement therefore suffices for the set-theoretic part of every filled operation. Outline needs one-dimensional edge ownership and chain formation, and open paths contribute cutters without nonzero filled winding. Equal paint here means equal RGB tuples only; general opacity, blend, gradient and effect equivalence were not tested. Adobe documents additional appearance constraints in its [Pathfinder panel overview](https://helpx.adobe.com/illustrator/desktop/manage-objects/reshape-transform-objects/pathfinder-panel-overview.html).

For two filled sets with finite area, inclusion-exclusion follows pointwise from their indicators: area(union)+area(intersection)=area(A)+area(B); area(xor)=area(A)+area(B)-2area(intersection); area(difference)=area(A)-area(intersection). These are mathematical invariants, not invariants of an empty-result fallback or separately stroked artwork.

## Exact finite-cell reference implementation

The orthogonal oracle uses every x/y coordinate of the integral authored, captured and expanded boundaries. Each open rectangular cell has a doubled integer center, so winding ray tests can use only integer comparisons; no sampled point lies on a boundary. Cell area is the integer product of side lengths. Adjacent equal-label cells connect across edges. The resulting canonical component partition is compared cell-by-cell to the output's object ownership, not merely by area or count. Separate compound child contours are grouped before winding evaluation.

Coordinates within 1e-8 pt of an integer are normalized to that integer; other coordinates or curved/open source geometry are excluded. This is exact *after* normalization and restricted to the eligible profile, not a certificate for the complete corpus. The oracle computes filled coverage and paint, compares component partitions, and separately measures Outline as atomic undirected edge multisets with multiplicity and stroke RGB. It does not certify path direction, chain ordering, stroke widths or exact anchor lists.

80 new integral rectilinear fixtures were specified before collection: eight scenarios crossed with ten operations. Scenarios include triple and quadruple overlap, nesting, a compound hole, repeated paint, unpainted art, disjoint operands and shared edges. The original corpus contributes 99 eligible unique cases. All 80 new cases are eligible; 179 total.

## Results

Original policy, including the prospective multi-operand tests:

| Operation | Eligible | Filled coverage / paint | Component partition | Empty-result retained appearance |
|---|---:|---:|---:|---:|
| Unite | 32 | 32 | 32 | 0 |
| Minus Front | 23 | 22 | 22 | 1 |
| Intersect | 32 | 17 | 17 | 15 |
| Exclude | 23 | 22 | 22 | 1 |
| Minus Back | 9 | 8 | 8 | 1 |
| Divide | 12 | 12 | 12 | 0 |
| Trim | 12 | 12 | 12 | 0 |
| Merge | 12 | 12 | 12 | 0 |
| Crop | 12 | 12 | 10 | 0 |
| Outline | 12 | 11 edge multisets | 11 painted edge multisets | n/a |

There are 167 filled-operation cases. Of these, 149 match both coverage and paint; the other 18 have mathematically empty predicted regions but retain the captured source appearance. Name retention is measured separately, because the even-odd compound case is reoriented and renamed without changing its painted set. This is consistent with route-specific empty-result handling, not evidence that the source objects are structurally unchanged.

The original Crop policy partitioned by the full membership mask. In two cases it preserved boundaries that Illustrator removed. Replacing that label with highest painted underlying operand yields 12/12 matching Crop partitions. It is a post-hoc correction, not a new held-out score.

Outline is not solved: on the two-object unpainted fixture the first hypothesis predicts 525 pt of edge length but the observation is 400 pt. An alternative excludes boundaries with unpainted top ownership on both incident faces, fixing this case but failing the new three-object unpainted fixture (850 versus 930 pt). Both candidate rules score 11/12; neither should be generalized. The exact counterexamples are retained.

The original and revised scores, every excluded fixture and every measured mismatch are in [orthogonal-score.json](../data/orthogonal-score.json). This is a complete reference study of the ten policy categories within a bounded profile, not a claim of general Illustrator parity.