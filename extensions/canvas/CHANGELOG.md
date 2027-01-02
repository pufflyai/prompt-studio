# canvas

## 0.3.1

_2027-01-02_

### Patch Changes

- a1ce17c: Find related UI Canvas examples together under the extension's name in Extensions.

## 0.3.0

_2026-12-30_

### Minor Changes

- 4e2be20: Join a live Canvas review, see temporary frame moves and follow a teammate without saving their camera.
- 8841156: Pages use less vertical space. The tabs of a page, its search, filters and buttons share one row.

### Patch Changes

- 0ab09eb: A canvas that you open as a tab starts in the side panel.
- 487095f: Compose native view layouts in each extension and use the shared React entry lifecycle for Planner settings, milestones and Needs attention. Existing commands, routes and saved views keep their identities.

## 0.2.1

_2026-12-16_

### Patch Changes

- cd23000: Support the Prompt Studio 0.7 extension API.

## 0.2.0

_2026-12-13_

### Minor Changes

- 02e7e34: Only frame positions and saved parameter versions are shared with the project now. The camera (pan and zoom), frame themes and the version each frame shows stay on the device you chose them on, so looking around a canvas no longer uploads changes or changes what your other devices show. Camera, theme and version choices saved before are reset once.

  Agents can no longer choose what a person's canvas shows: `parameters.select`, `compare.read`, `compare.update`, `review.read`, `review.update` and `review.playback` are removed. Motion frames start from their source values instead of a saved review.

### Patch Changes

- a153d03: Find and open moved canvases by their current source path and keep their saved layouts.
- e7cb127: Complete first-party extension translation catalogs, including Swedish.

## 0.1.4

_2026-12-03_

### Patch Changes

- 9661489: Show a static Cloud sync indicator, reopen closed tabs from their panel, and group the Planner timeline by ordinary ticket tags while keeping milestone settings. Conversation errors fill the message width and remain visible without a dismiss action.

## 0.1.3

_2026-11-30_

### Patch Changes

- 188fcb5: Open UI Canvas designs as standalone pages and preserve the live viewer while switching designs.

## 0.1.2

_2026-11-29_

### Patch Changes

- 958363f: Keep extensions available on the next host API while retaining compatibility with previously supported hosts.
- 2c01704: Allow another parameter save when the selected Canvas version has been repaired after a validation error.
- f7e08bd: Switch between canvases faster by sharing preview assets and project fonts, and keep the two most recent designs live.

## 0.1.1

_2026-11-21_

### Patch Changes

- cd78f5b: Keep a hidden UI Canvas design from pulling the person back to UI Canvas when its canvas is removed.
- ac7ed05: Keep UI Canvas upgrades working by including the dependency its webview needs to open.
- 1a939bf: Keep frame controls visible when focusing the selection overlay of a tall Canvas preview.
- b510245: Prepare bundled extensions for API 0.5 without dropping their existing host ranges, and return Planner, Reports and Artifacts paths and links using the host-provided owner.

  Use publisher-qualified Planner and Reports commands in shipped skills, prompts, help examples and documentation so agent instructions also work after the API 0.5 shortcut removal.

  Keep ticket page ancestry and fresh draft ignore rules on the host-provided owner, including timeline rows, pulls and workspace provisioning.

- 468076b: Move resource pages between panels, keep resource creation in the receiving tabs, open resource links as Side previews, and unify Main page and tab headers.
- 324e652: Preserve shared project and document state while views switch or reopen, adopt retained read owners and scoped invalidation, and keep required saves and bounded recovery work with their domain owners.

## 0.1.0

_2026-11-12_

### Minor Changes

- 3d76d3a: UI Canvas shows the project's own canvases from the build that `pstdio-canvas watch` writes, reloads only the frames whose code changed, and no longer ships a prebuilt catalog; canvas code always imports the `@pstdio/canvas` that runs the build; `@pstdio/canvas` no longer exports `./indexer`.
- 1e3a060: Review motion studies and shader versions in UI Canvas, with parameters and explicit version saving in a right-hand editor and the selected animation’s timeline and transport in a bottom tray.

  Show the selected animated frame’s timeline and transport in a contextual bottom tray, using the shared UI keyframe timeline. Keep parameter and version editing in the right menu.

- 547e56b: Keep Canvas and Lab state in ordered record fields, migrate retained shared content, and document explicit collaborative text and paged logs.

### Patch Changes

- 17d728e: Keep previews loading their build reliably when the browser delivers the child bootstrap request before passive effects run.
- 8a04361: Open the Frame editor only for frames with parameters, and show the frame's Props JSON there instead of a Props and source section on every frame.
- a24082b: Describe how to propose a ticket's design in a `proposals/` folder built from copies of the real components.
- 49d4b5e: Use the shared UI resolver's `user-round-key` icon for Prompt Studio Cloud sign-in and update the Canvas Cloud previews.
- b2fec01: Add Cloud status and settings designs to UI Canvas.
- 93d1e74: Declare extension IDs and official harness SVG logos with Gallery Thumbnails for UI Canvas, optional Agent Reports, Themes, and unlisted Remote Workspaces.
- afd5581: Organize the Canvas catalog by purpose and consolidate navigable examples into fewer frames; make in-frame navigation the default for Canvas authoring.
- ed40a9d: Keep maintained extensions loadable across the existing and upcoming ordered-storage API hosts.
- 1e3a060: Remove the retired Motion Lab and Shader Lab extensions and their legacy import bridges. UI Canvas owns motion reviews, shader versions, and comparison choices.
- 2e313d0: Use the gallery-thumbnails icon for canvas resources and open UI Canvas on the last visited design, falling back to the first available canvas or setup guidance.
- 706ab86: Keep Cloud and performance monitoring optional, install Workspaces through Coding setup, show Home and Onboarding as preinstalled, and remove duplicate Cloud status and settings headings.

## 0.0.1

_2026-10-31_

### Patch Changes

- 2f9afd0: Keep themes steady across projects, share theme conversion, and add Prompt Contrast Light and Dark.
- 8e004ed: Read UI Canvas's design pages from `@pstdio/ui` and let canvas files theme their frames from their `.canvas/preview.tsx` decorators.
- 2523fc7: Refresh native previews for project-scoped storage refreshes.
- bb32c46: Keep Canvas freshness hashes in a local cache to avoid unrelated pull request conflicts.
- b5d3e2c: Replace Storybook preview tooling with native Canvas composition and critical Playwright checks; limit visual verification guidance to critical risks; distribute UI Canvas as an optional extension with a working-with-Canvas skill and dependency-scoped frame startup.
- 856afcf: Keep retained workbenches isolated while switching between projects.
- e9a3e6c: Build the preview catalog from source instead of keeping it in Git.
- 5d353fb: Keep preview imports within the Canvas startup concurrency limit.
- 1d15cbb: Load only each Canvas frame's compiled dependencies, cache immutable preview assets, and prioritize visible frame startup while preserving sandbox isolation and drafts.
- 790af40: Remove the last Storybook leftovers: MDX documentation pages, Storybook-only canvas fields and the migration ledger; frames now read plain `description` and `fullscreen` fields.
- a2926f3: Build Canvas preview archives and source fingerprints correctly on Windows.
