# Pathfinder Studio

A canvas-first browser workbench using the repository's actual Rust/WebAssembly geometry functions in a dedicated worker, with ZoomPort camera control.

## Run locally

From the repository root:

```sh
npm ci --prefix apps/studio
npm run wasm --prefix apps/studio
npm run dev --prefix apps/studio
```

For production: `npm run build --prefix apps/studio`. Install Chromium using `npx playwright install chromium` from the studio directory, then run `npm test --prefix apps/studio`. Set `PF_BROWSER_CHANNEL=chrome` to use installed Chrome.

## Viewport

The main editor and laboratories own independent ZoomPort cameras, using the upstream native SVG adapter and DOM input binding. ZoomPort 0.1.0 is vendored from commit df030a37364561b485eb27c03280d6b8ef444cb7 because its packages are not yet available from npm; see the vendor provenance manifest and MIT license.

- Cursor-anchored zoom, trackpad pan, Space/Hand or middle-button pan, momentum, reduced-motion support, and touch pinch.
- Zoom from 2.5% to 3200%; fit selection (F), actual size (1), fit artwork (0), presets and custom percentages.
- Screen-space handles, adaptive rulers, preserved viewport center when panels resize.

## Editing

- Select, Shift-toggle, directional marquee, multi-object affine transforms, independent-axis group resizing, anchored resizing, rotation, Shift constraints, Alt center resize and duplicate-drag.
- Smart snapping to object bounds, artboard and grid; visible alignment guides.
- Click-drag Bézier pen with mirrored handles, Enter to finish an open path, first-anchor click to close.
- Direct anchor and control-handle manipulation; double-click an existing segment to insert an anchor, and use the anchor toolbar to smooth, collapse or remove an interior anchor. Escape cancels a gesture without committing it.
- Transactional drag and inspector scrubbing, mixed numeric values, arithmetic expressions, undo/redo with selection restoration.
- Resizable persistent panels, context menu, layer reordering, movable split comparison, keyboard nudge and native Tab navigation.

## Geometry

Ten Boolean operations, selectable grid or experimental curve-native backends, SVG import/paste/drop, source editing, three engine profiles, live comparison and SVG/JSON export. Contact, stroke-expansion, finite-cutting and algebraic/hull laboratories use the corresponding WASM APIs.

## SVG object editing

Imported documents remain in an isolated SVG image context. The searchable XML tree exposes nested elements, paint servers and effect nodes; the inspector edits supported attributes, visibility, sibling order, duplication and removal. Changes are undoable and go through the existing WASM preview pipeline. The original source is not injected into the application DOM.

Convert explicitly promotes supported solid-vector documents into native editable objects: paths, rectangles (including rounded corners), circles, ellipses, polygons, polylines and lines, with inherited solid paint and positive-determinant affine transforms. Unsupported appearance features fail closed and leave the source intact. Undo restores the original SVG. Input and result are framed in a common intrinsic viewport for explicit SVG dimensions.

Group resizing preserves the complete positive-determinant affine transformation, including shear. Shape bounds are computed from transformed path geometry, not from rotated bounding-box corners. Double-click insertion subdivides normalized lines or cubic segments; cubic subdivision preserves the underlying curve. Anchor removal and smoothing intentionally change the curve.

## Verification and performance

The Chrome Playwright regression suite covers real WASM operations, source edits, undo/redo, conversion, affine resizing, Bézier subdivision, ZoomPort input and mobile touch emulation. The synthetic 128-object navigation test enforces exactly one camera transform write per wheel frame, no shape-attribute mutations, and no edit-history transactions.

One 60-frame headless Chrome sample on the development workstation: 60 camera writes, 0 geometry writes, handler p50 0.2 ms and p95 0.3 ms, frame interval p50/p95 16.7 ms. These are workload-specific measurements, not universal rendering guarantees.

## Boundaries

The native conversion subset excludes unsupported appearance, reflected transforms, excessive geometry, ambiguous clipping and relative geometry units; complex documents remain XML-editable rather than fully direct-editable. Direct anchor editing normalizes supported paths to absolute line/cubic commands, approximating arcs; visual handles are limited to 256 commands per path. Anchor removal/smoothing is limited to interior nodes with two adjacent segments. Full SVG 2 CSS conformance, complete Illustrator pen parity and physical-device/cross-browser visual equivalence are not claimed.

The worker coalesces requests and rejects stale revisions. Imported SVG never enters application DOM as markup. Local document recovery requires no account or backend.

## Publish

Run `npm run publish --prefix apps/studio` from the root after committing and pushing the intended source. This builds the source and publishes the generated static site to `gh-pages` in an isolated temporary Git repository.

[SVG engine contract](../../docs/SVG_ENGINE.md) · [Boolean engine](../../docs/BOOLEAN_ENGINE.md) · [Geometry extensions](../../docs/GEOMETRY_ENGINE.md)
