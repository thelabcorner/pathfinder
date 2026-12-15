# Pathfinder Studio

A canvas-first browser workbench for Pathfinder. The studio uses the repository's actual Rust/WebAssembly functions in a dedicated worker; the interface does not substitute JavaScript Boolean approximations.

## Run locally

From the repository root:

```sh
npm ci --prefix apps/studio
npm run wasm --prefix apps/studio
npm run dev --prefix apps/studio
```

For a production build: `npm run build --prefix apps/studio`. The Vite build uses relative asset paths and is suitable for a GitHub Pages project subpath. To run browser tests after building, install Chromium with `npx playwright install chromium` from `apps/studio`, then run `npm test --prefix apps/studio`. Set `PF_BROWSER_CHANNEL=chrome` to use installed Chrome.

## Workbench

- Ten Boolean operations with custom geometry glyphs and selectable grid or experimental curve-native backends.
- Editable specimens, selection, direct anchor/control-handle editing, transforms, polygon pen, primitive creation, snapping, zoom/pan, rulers, layer ordering, hide/lock, and undo/redo.
- SVG source import/paste/drop, source editing, three engine profiles, live comparison, and output SVG or JSON export.
- Contact, stroke-expansion, finite-cutting, and algebraic/hull laboratories backed by the corresponding WASM API.
- Inter, Lucide, dense zinc light/dark tokens, 24px inspector controls, inset layer rows and flat sections; derived from the PresGen Premium UI v3.1 and Workmark design vocabulary.
- Local document recovery and theme preferences. No account or backend required.

## Boundaries

This is an experimental geometry studio, not a complete Illustrator replacement. Imported SVG documents are displayed in an isolated image context and edited as source rather than automatically converted to editable object trees. The retained appearance profile supports the five set operations and retains the input compositing scene under the computed geometry. Direct anchor editing normalizes supported paths to absolute line/cubic commands (arcs are converted to cubic approximations); the visual handles are limited to 256 commands per path. The polygon pen is not yet a full interactive Bézier pen. The Rust engine's input/operand/precision limits remain in effect. Browser visual-equivalence certification and complete SVG 2 CSS conformance are not claimed.

The worker coalesces requests, rejects stale revisions, and terminates over-budget computations. The current document is saved locally. Imported SVG never enters application DOM as markup. Output is exported explicitly.

## Publish

Run `npm run publish --prefix apps/studio` from the repository root after committing and pushing the intended source. The script builds the current committed source, then uses an isolated temporary Git repository to publish only the generated static site to `gh-pages` with source provenance. Configure GitHub Pages to deploy from the root of that branch. The script never changes the main worktree's branch or force-pushes.

[SVG engine contract](../../docs/SVG_ENGINE.md) · [Boolean engine](../../docs/BOOLEAN_ENGINE.md) · [Geometry extensions](../../docs/GEOMETRY_ENGINE.md)
