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

- Select, Shift-toggle, directional marquee, multi-object transforms, anchored resizing, rotation, Shift constraints, Alt center resize and duplicate-drag.
- Smart snapping to object bounds, artboard and grid; visible alignment guides.
- Click-drag Bézier pen with mirrored handles, Enter to finish an open path, first-anchor click to close.
- Direct anchor and control-handle manipulation; Escape cancels a gesture without committing it.
- Transactional drag and inspector scrubbing, mixed numeric values, arithmetic expressions, undo/redo with selection restoration.
- Resizable persistent panels, context menu, layer reordering, movable split comparison, keyboard nudge and native Tab navigation.

## Geometry

Ten Boolean operations, selectable grid or experimental curve-native backends, SVG import/paste/drop, source editing, three engine profiles, live comparison and SVG/JSON export. Contact, stroke-expansion, finite-cutting and algebraic/hull laboratories use the corresponding WASM APIs.

## Boundaries

Imported SVG is displayed in an isolated image context and edited as source rather than automatically converted into editable object trees. Direct anchor editing normalizes supported paths to absolute line/cubic commands, approximating arcs; visual handles are limited to 256 commands per path. Group scaling is proportional. Advanced Illustrator-style pen operations, full SVG 2 CSS conformance and cross-browser visual equivalence are not claimed.

The worker coalesces requests and rejects stale revisions. Imported SVG never enters application DOM as markup. Local document recovery requires no account or backend.

## Publish

Run `npm run publish --prefix apps/studio` from the root after committing and pushing the intended source. This builds the source and publishes the generated static site to `gh-pages` in an isolated temporary Git repository.

[SVG engine contract](../../docs/SVG_ENGINE.md) · [Boolean engine](../../docs/BOOLEAN_ENGINE.md) · [Geometry extensions](../../docs/GEOMETRY_ENGINE.md)
