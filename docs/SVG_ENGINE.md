# SVG geometry adapter

Pathfinder accepts SVG XML directly through the same Rust geometry engines used by its native and WASM interfaces. One painted shape is one operand in back-to-front document order. Compound subpaths within a shape share its winding rule.

## Example

~~~json
{"svg":"<svg xmlns=\"http://www.w3.org/2000/svg\"><rect width=\"100\" height=\"100\"/><circle cx=\"80\" cy=\"50\" r=\"40\"/></svg>","operation":"union","backend":"curves","epsilon":0.000001}
~~~

Pass this JSON to `pathfinder --svg` on stdin. The response is `{"svg":"...","result":{...}}` and includes the existing backend result. For grid mode select `backend: "grid"` and supply `curve_tolerance` for any curved geometry. The SVG result uses a generated conservative control-point bounding viewBox.

For raw SVG input and output (POSIX shell or cmd.exe):

~~~sh
pathfinder --svg-xml union curves 0.000001 < input.svg > output.svg
~~~

The final argument is the curve sweep epsilon or grid cubic approximation tolerance, depending on backend. Grid mode uses the default grid size of 0.000001. Use JSON to override the grid size.

## Supported geometry

- Path commands (absolute/relative, shorthand, quadratic and cubic, elliptical arcs and multiple subpaths).
- Rectangles including rounded corners, circles, ellipses, polygons and filled polylines.
- Nested group transforms, solid opaque CSS colors, inherited fill and fill-rule, and supported inline style declarations.
- All ten existing Boolean operation policies. Outline is serialized with a display-only 1-user-unit stroke; the underlying result retains its zero-width semantics.
- SVG user-space coordinates, including nonzero origins; viewport sizing is not materialized. Filled open paths are implicitly closed per SVG semantics. Empty and unpainted shapes are skipped.

Elliptical arcs are approximated by kurbo cubics before the engine, and the curve engine remains experimental. SVG import is a strict geometry subset, not a browser renderer: strokes must be expanded beforehand; gradients, masks, clip paths, opacity, CSS classes/stylesheets, text, images, references, nested viewports and unsupported attributes are rejected. DTDs and external resources are not processed. XML size, nesting, node counts, path commands, coordinates, operands and solver budgets are bounded.

## SDKs

TypeScript: `createSvgEngine(wasm)(request)`. Python: `execute_svg(request, executable="pathfinder")`. Rust: `svg::import` or `svg::execute`. WASM: `svg_wasm(JSON.stringify(request))`.

References: SVG 2 paths and transforms, svgtypes parser, roxmltree, and kurbo.
