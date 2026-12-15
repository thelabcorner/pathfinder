# SVG geometry adapter

Pathfinder accepts SVG XML through the shared Rust grid and curve engines. It exposes two explicitly selected normalization contracts.

| Feature | Strict (default) | Document (document: true) |
|---|---|---|
| Path commands, compound paths, primitive shapes | Yes | Yes |
| Input coordinates | f64 SVG user units | normalized f32 SVG viewport geometry, converted to f64 for Boolean computation |
| Transforms and solid fills | Yes | Yes |
| Embedded CSS, inheritance and currentColor | Limited inline properties | usvg static CSS normalization |
| Nested viewports, viewBox, physical and relative units | Not materialized | Supported by usvg |
| Internal use/symbol references | No | Bounded expansion |
| Stroke expansion, caps, joins, dashes, paint-order | No | Expanded into filled geometry |
| Clip paths | No | Destructively intersected before the requested operation |
| Opaque linear/radial gradients | No | Paint identity and transformed gradient reconstruction |
| Text | No | Outline from caller-supplied font data |
| External resources | Rejected | Rejected |
| Images, masks, filters, blend modes | Rejected | Retained appearance mode only |
| Partial opacity and patterns | Rejected | Retained appearance mode only |
| Non-scaling stroke | Rejected | Host-coordinate stroke expansion |
| Animation and dynamic CSS | Rejected | Outside supported profile |

## Examples

~~~json
{"svg":"<svg xmlns=\"http://www.w3.org/2000/svg\"><rect width=\"100\" height=\"100\"/><circle cx=\"80\" cy=\"50\" r=\"40\"/></svg>","operation":"union","backend":"curves","epsilon":0.000001}
~~~

Pass this JSON to pathfinder --svg on stdin. Add "document":true to enable the normalized document contract. The response includes svg and result, with paint_definitions when gradients are present.

For raw SVG input and output (POSIX shell or cmd.exe):

~~~sh
pathfinder --svg-xml union curves 0.000001 < input.svg > output.svg
pathfinder --svg-document union grid 0.001 < input.svg > output.svg
~~~

The final argument is curve sweep epsilon or grid cubic approximation tolerance, depending on backend. Grid mode uses the default grid size of 0.000001. Use JSON to override it. The emitted SVG uses a generated conservative control-point bounding viewBox.

## Document semantics

The normalizer is usvg 0.48.1, with explicit font data and no filesystem or network image resolver. Its geometry is single precision; selecting this mode trades strict f64 input parsing for broader document normalization. It resolves shapes, styles, transforms, internal references, and viewports before the shared Pathfinder kernels operate.

Each painted shape contributes its filled area in document paint order. A fill and expanded stroke are separate operands, ordered by SVG paint-order. Groups are traversed, not treated as atomic operands. Clip paths are unioned from their child geometry and intersected with the affected painted operands, preserving their paint. The selected backend and tolerance are reused for clipping. Clip operations can introduce additional rounding or curve-sweep error. The result is destructive geometry rather than a retained clipping group.

Opaque gradients retain their original normalized user-space mapping, including transforms and spread method. An internal collision-free color token permits reuse of existing ownership algorithms; it is never exposed as RGB in the result. A gradient region has fill:null plus fill_paint; an Outline edge may have stroke:null plus stroke_paint. Both refer to the paint_definitions map and the emitted SVG defs. Merge compares normalized paint definitions, not merely the input gradient IDs. This is geometry ownership, not Adobe appearance equivalence.

Text requires fonts_base64 (an array of standard base64 font binaries) in the JSON request. Optionally set default_font_family to a supplied family; otherwise the first supplied family is the default. Missing font/glyph resolution is rejected when detected. No host font discovery, remote fonts, or font embedding occurs in the output. Text is converted to vector outlines. This is not a browser text-layout certification. Bitmap glyphs are rejected.

All ten Boolean operation policies are available. Outline is serialized with a display-only one-user-unit stroke; the underlying result retains zero-width semantics. The geometry backend retains its existing limits, including 16 operands. The adapter also bounds XML nodes/depth, reference expansion, path segments, text, clip operations, and dash complexity. Unsupported appearance must not be treated as certified: usvg is a static normalizer, not a full SVG 2 browser or compositor. CSS support is limited to its implemented subset; author styles using unsupported CSS syntax may be normalized differently. Masks, raster assets, filters, translucent paint and patterns require retained appearance mode. Animation, CSS transform origins and external resource resolution are not supported. The strict mode remains preferable for numerical geometry studies.

## SDKs

TypeScript: createSvgEngine(wasm)(request). Python: execute_svg(request, executable="pathfinder"). Rust: svg::import for strict operands or svg::execute for either mode. WASM: svg_wasm(JSON.stringify(request)).

## Verification

cargo test --locked --test svg_document exercises CSS, use, viewports, clip geometry, dashes, opaque gradient reconstruction and collisions, invalid resources, and invalid font data. Set PATHFINDER_TEST_FONT to an existing font file to exercise actual caller-supplied font outlining. No font file is stored in this repository.

tools/svg-parity.mjs exercises all ten operations on both backends in both strict and document mode through native CLI and TypeScript/WASM.

References: SVG 2 paths, coordinate systems, painting, clipping and text; usvg, tiny-skia-path, svgtypes, roxmltree, kurbo.

## Retained appearance mode

Set document=true and retain_appearance=true to preserve the normalized source scene inside a vector clipping path computed by Pathfinder. This is a separate semantic contract, not a transparent replacement for destructive paint ownership. Supported operations: union, intersection, difference (Minus Front), minusBack and xor. Divide, Trim, Merge, Crop and Outline remain destructive-only.

The returned appearance_semantics is "source-composite-clipped-to-geometric-set". The result geometry represents vector coverage, not alpha coverage. The normalized source retains stacking order, paint servers (including patterns), per-paint and group opacity, blend/isolation attributes supported by usvg, masks, and supported filter primitives. Filter spill beyond the computed set is clipped. Masks and transparent image pixels do not subtract from the Boolean geometry. Raster/embedded SVG images contribute their transformed image viewport/painted rectangle, not a traced alpha contour. No whole-document rasterization occurs. The output retains the original normalized canvas dimensions, not a tight crop. Region fill values in retained mode are null, because a single RGB ownership label would be misleading.

For embedded images, only validated base64 PNG, JPEG, GIF, WebP and one level of self-contained SVG are admitted. MIME signatures, dimensions and input budgets are checked, but full raster decoding and animated image playback depend on the consumer renderer. Filesystem/network resources, DTDs, scripts, event handlers and nested image resources remain forbidden. SVG filters/masks/patterns depend on usvg's implemented static profile; browser rendering equivalence is not guaranteed.

Non-scaling strokes are expanded in host viewport coordinates in either document contract. The presentation attribute, inline style and supported stylesheet selectors are resolved, including important declarations. Anonymous shapes receive collision-avoiding IDs; where stylesheet attribute selectors could change their matches, provide explicit IDs. Referenced definitions, use/marker combinations, and unsupported vector-effect values are rejected rather than approximated.

~~~sh
pathfinder --svg-appearance intersection grid 0.001 < input.svg > output.svg
~~~

~~~json
{"svg":"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"100\" height=\"100\"><g opacity=\"0.5\"><rect width=\"30\" height=\"30\"/><rect x=\"15\" width=\"30\" height=\"30\" fill=\"red\"/></g></svg>","document":true,"retain_appearance":true,"operation":"union","backend":"grid","curve_tolerance":0.001}
~~~

The TypeScript, Python and WASM JSON interfaces use the same request fields. The static CSS implementation is still a subset: arbitrary CSS selectors, at-rules, CSS transforms/origins, dynamic states, animations, scripts, foreignObject and full SVG 2 browser conformance are not promised.
