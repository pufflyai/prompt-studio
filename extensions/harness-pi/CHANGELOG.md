# harness-pi

## 0.47.1

_2026-12-22_

### Patch Changes

- 6ee3cea: Update Pi to 1.11.0 and offer supported thinking levels for models including Claude Opus and Sonnet 5.6.

## 0.47.0

_2026-12-19_

### Minor Changes

- 89041d9: Send messages to Pi while it works. Pi reads them after its current tool calls, before its next model call.

## 0.46.5

_2026-12-16_

### Patch Changes

- cd23000: Support the Prompt Studio 0.7 extension API.

## 0.46.4

_2026-12-14_

### Patch Changes

- efc4afa: Start the bundled Pi CLI when a compiled host cannot discover the installed package.

## 0.46.3

_2026-12-13_

### Patch Changes

- e7cb127: Complete first-party extension translation catalogs, including Swedish.
- 2e36f91: Update dashboard and standalone extension dependencies to patched versions of Zod and cross-spawn.
- 2269198: Update the bundled Pi CLI to 0.79.10.

## 0.46.2

_2026-11-29_

### Patch Changes

- 958363f: Keep extensions available on the next host API while retaining compatibility with previously supported hosts.

## 0.46.1

_2026-11-21_

### Patch Changes

- b510245: Prepare bundled extensions for API 0.5 without dropping their existing host ranges, and return Planner, Reports and Artifacts paths and links using the host-provided owner.

  Use publisher-qualified Planner and Reports commands in shipped skills, prompts, help examples and documentation so agent instructions also work after the API 0.5 shortcut removal.

  Keep ticket page ancestry and fresh draft ignore rules on the host-provided owner, including timeline rows, pulls and workspace provisioning.

## 0.46.0

_2026-11-12_

### Minor Changes

- 8e68cbf: Support independent conversation forks through a selected agent reply without starting a model turn.

### Patch Changes

- bfaee04: Read the bundled Pi version from its installed package metadata without starting the agent for each compatibility check.
- 93d1e74: Declare extension IDs and official harness SVG logos with Gallery Thumbnails for UI Canvas, optional Agent Reports, Themes, and unlisted Remote Workspaces.
- ed40a9d: Keep maintained extensions loadable across the existing and upcoming ordered-storage API hosts.
- b6975d0: Inspect native agent quotas through extension commands and show available quotas on Home with saved usage history from period start, full-width single charts or side-by-side windows with legends, automatic refresh, forecasts, and harness selection with names and icons. Bound Claude quota process-tree cleanup and keep OpenCode budget histories separate from Go windows.
- ea3ad77: Bound native tool-result retention and publish only changed conversation messages.

## 0.45.0

_2026-10-31_

### Minor Changes

- f5cbfe6: Add an optional Pi coding agent harness with native session history and streaming tool results.

### Patch Changes

- 65c0f36: Fix Pi security alerts by migrating to the maintained package and requiring Pi 0.79.0 or newer.
