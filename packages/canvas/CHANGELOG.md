# @pstdio/canvas

## 0.54.0-nightly.20270101030212

_2027-01-01_

### Minor Changes

- f1a9fc3: Show participants, follow a presenter and highlight a selection on a shared board.

## 0.53.0

_2026-12-18_

## 0.52.0

_2026-12-15_

### Patch Changes

- 3954ab9: Keep Canvas rebuilds working on Windows when a reader briefly holds the previous build manifest open.

## 0.51.0

_2026-12-08_

## 0.50.1

_2026-12-03_

## 0.50.0

_2026-11-30_

## 0.49.0

_2026-11-29_

### Patch Changes

- f7e08bd: Switch between canvases faster by sharing preview assets and project fonts, and keep the two most recent designs live.

## 0.48.0

_2026-11-21_

## 0.47.0

_2026-11-12_

### Minor Changes

- 3d76d3a: UI Canvas shows the project's own canvases from the build that `pstdio-canvas watch` writes, reloads only the frames whose code changed, and no longer ships a prebuilt catalog; canvas code always imports the `@pstdio/canvas` that runs the build; `@pstdio/canvas` no longer exports `./indexer`.
- 1e3a060: Review motion studies and shader versions in UI Canvas, with parameters and explicit version saving in a right-hand editor and the selected animation’s timeline and transport in a bottom tray.

  Show the selected animated frame’s timeline and transport in a contextual bottom tray, using the shared UI keyframe timeline. Keep parameter and version editing in the right menu.

### Patch Changes

- d02b393: Pin React and React DOM dependencies and peer dependencies to exactly 19.2.4.

## 0.46.0

_2026-10-31_

### Minor Changes

- 63f0303: Publish `@pstdio/canvas` with a `pstdio-canvas` command that builds and watches a project's `.canvas.tsx` files for UI Canvas.
- 8e004ed: Breaking for `@pstdio/canvas`: decorators now receive the frame's theme as `{ id, mode, tokens? }` instead of a string, `setup` is removed, `CanvasVariant` and `CanvasProject` are renamed to `CanvasFrame` and `CanvasPreview`; builds also support Vite `?raw` and `?url` imports, keep state for common controls, record each frame's `defaultTheme`, and rebuild when `tsconfig.json` files or the builder change.
