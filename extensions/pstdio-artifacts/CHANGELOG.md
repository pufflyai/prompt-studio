# pstdio-artifacts

## 0.48.1

_2027-01-02_

### Patch Changes

- a1ce17c: Find related UI Canvas examples together under the extension's name in Extensions.

## 0.48.0

_2026-12-30_

### Minor Changes

- 8841156: Pages use less vertical space. The tabs of a page, its search, filters and buttons share one row.

### Patch Changes

- 487095f: Compose controls and panels with their views. Keep extension actions out of workbench chrome while retaining clicked-resource actions and keyboard access.

## 0.47.5

_2026-12-23_

### Patch Changes

- 4d6e15f: Use the renamed `pst-dashboard` directory in the Artifacts guide’s component test references.

## 0.47.4

_2026-12-16_

### Patch Changes

- cd23000: Support the Prompt Studio 0.7 extension API.
- 3be580f: Keep Alt+Shift+R for reopening tabs, move panel positioning to Alt+Shift+P and update shortcut and settings guides.
- f825359: Rename Artifacts to Pages in the workbench, extension catalog, and onboarding.

## 0.47.3

_2026-12-13_

### Patch Changes

- e7cb127: Complete first-party extension translation catalogs, including Swedish.

## 0.47.2

_2026-12-12_

### Patch Changes

- 2e36f91: Update dashboard and standalone extension dependencies to patched versions of Zod and cross-spawn.

## 0.47.1

_2026-11-29_

### Patch Changes

- f118a0f: Make fragment links jump to sections in artifact previews and HTML exports, and explain how to share links to other pages.
- 91c45eb: Declare artifact publication as a write so the workbench can show its progress and retain an uncertain outcome.
- 958363f: Keep extensions available on the next host API while retaining compatibility with previously supported hosts.

## 0.47.0

_2026-11-21_

### Minor Changes

- bed751b: Export any saved artifact version as portable HTML with its theme and embedded content, from the artifact actions menu beside the breadcrumb or CLI.

  Open artifacts as single-resource pages and choose saved versions from a bounded, scrollable dropdown in the panel header, with creation dates and checked radio selection.

  Match preview and exported HTML scrollbars to the shared ScrollArea theme.

- 52fbda2: Use canonical first-party package names and concise Notes commands on migration-capable API 0.5 hosts. Remove declared global CLI shortcuts and use publisher-qualified Planner and Reports commands.
- 324e652: Preserve shared project and document state while views switch or reopen, adopt retained read owners and scoped invalidation, and keep required saves and bounded recovery work with their domain owners.

### Patch Changes

- b510245: Prepare bundled extensions for API 0.5 without dropping their existing host ranges, and return Planner, Reports and Artifacts paths and links using the host-provided owner.

  Use publisher-qualified Planner and Reports commands in shipped skills, prompts, help examples and documentation so agent instructions also work after the API 0.5 shortcut removal.

  Keep ticket page ancestry and fresh draft ignore rules on the host-provided owner, including timeline rows, pulls and workspace provisioning.

- a0fb3f5: Keep action errors local and dismissible, show system notices in the status bar, and represent workspace readiness in the conversation controls.

## 0.46.1

_2026-11-12_

### Patch Changes

- 24e602d: Make the system diagram example ask for running systems, checked facts, real technology icons, a legend dialog, and a flow dropdown, so first drafts need fewer fixes.
- fd5af30: Pin React and React DOM to exactly 19.2.4 in extension manifests and lockfiles.
- 96415ed: Install the Sessions provider by default and use its public navigation refs, preserving legacy URLs and saved panels through the same native renderer.
- 93d1e74: Declare extension IDs and official harness SVG logos with Gallery Thumbnails for UI Canvas, optional Agent Reports, Themes, and unlisted Remote Workspaces.
- ea8ca3f: Clarify command palette names and groups, fill missing icons, and show assigned shortcut sequences.

  Raise the compiled core binary limit to 280 MB.

- afd5581: Organize the Canvas catalog by purpose and consolidate navigable examples into fewer frames; make in-frame navigation the default for Canvas authoring.
- ed40a9d: Keep maintained extensions loadable across the existing and upcoming ordered-storage API hosts.
- 3bfc96b: Show ticket-linked workspaces, artifacts, and other resources in one badge list with owner navigation and unavailable states.

## 0.46.0

_2026-10-31_

### Minor Changes

- e30c373: Keep the Artifacts library and resource viewers in independent panel placements.
- 2ff78f4: Add shared keyboard actions and contextual targets across core extensions and repository tools, with G R for Scribble navigation.
- 2ff78f4: Add one default shortcut per resource creation and navigation action through existing UI flows.
- 4eeef83: Keep extension files in the full-ID `.pstdio/extension-storage/pstdio.<name>/` folder; earlier name-only folders are not read.

### Patch Changes

- 8e004ed: Theme Artifacts canvases from their own preview so `@pstdio/canvas` builds render them.
- b5d3e2c: Replace Storybook preview tooling with native Canvas composition and critical Playwright checks; limit visual verification guidance to critical risks; distribute UI Canvas as an optional extension with a working-with-Canvas skill and dependency-scoped frame startup.
- 4eeef83: Require extension API 0.2 or newer, because the chat link support uses resource-kind APIs that API 0.1.7 hosts do not have.
- 5e25e20: Accept extension API 0.3, which refuses storage records over 256 KiB and commits over 4 MiB.
- e30c373: Keep one artifact list tab, offer it in Main while closed, and let users move it between panels.
- 16d0979: Use core record IDs in Planner, Reports, Notes and Artifacts and preserve stable migration imports.

## 0.45.0

_2026-10-22_

### Patch Changes

- d16f2d1: Open artifact snapshot paths from chat in the artifact viewer, with the artifact name on the link.
- 94321b6: Declare Note and Artifact actions once for consistent resource menus.
- 94321b6: Resolve missing and deleted artifacts without reporting command errors.

## 0.44.0

_2026-10-18_

### Patch Changes

- d3a0941: Keep extension configuration, drafts, prototypes, tickets, reports, and backups in extension-storage.
- 191998c: Link the publish-artifact skill to the public Artifacts and extension storage docs.

## 0.43.1

_2026-10-13_

## 0.43.0

_2026-10-12_

### Patch Changes

- f099340: Simplify the artifact library with separated project brief and system diagram buttons, make library breadcrumbs clickable, move resource actions into the breadcrumb header, add version icons, and register searchable artifact resources.

## 0.42.0

_2026-10-10_

### Patch Changes

- c7713f3: Show assigned shortcuts under extension names, add main navigation and creation defaults with matching command palette hints, let idle navigation labels use the space released by hidden actions, and avoid unused schema snapshot extraction at startup.
- 58be8c3: Keep the Artifacts extension private so releases do not attempt to publish it to npm.

## 0.41.0

_2026-10-08_

### Patch Changes

- f130437: Rewrite the extension READMEs and Planner docs for the new Docs tab on prompt.studio.
- 242bc5c: Add configurable UX refinement prototypes and publish optional Artifacts with header search.

## 0.40.0

_2026-10-02_

## 0.39.0

_2026-09-30_

### Minor Changes

- 266e1fd: Declare the extension API as the caret range `^0.1.0` instead of a list of alpha versions.

## 0.38.0

_2026-09-29_

## 0.37.0

_2026-09-29_

### Patch Changes

- 9ef96aa: Declare compatibility with explicit navigation and resource removal on extension API alpha.14.

## 0.36.1

_2026-09-28_

### Patch Changes

- a4f8c23: Ship a lockfile so installs download only runtime dependencies.

## 0.36.0

_2026-09-28_

### Patch Changes

- 42a6b1b: Declare conversation recovery and view dependencies for the next host API.
- 8a924d0: Use workspace APIs for project files, notes, reports, and ticket workflows.
- 6efb4bf: Stop positional OpenCode message ids from moving a removed turn's attachments to another turn, and complete the host API alpha.12 migration.

## 0.35.0

_2026-09-26_

## 0.2.4

_2026-09-25_

### Patch Changes

- fbb0c3e: Adopt explicit handler navigation and resource removal reporting in first-party extensions.
- Updated internal dependencies: `@pstdio/ui@0.26.0`, `@pstdio/sdk@0.25.0`

## 0.2.3

_2026-09-14_

### Patch Changes

- a4fa9de: Align extension Bun type definitions to 1.4.2.
- Updated internal dependencies: `@pstdio/sdk@0.24.1`, `@pstdio/ui@0.25.0`

## 0.2.2

_2026-09-10_

### Patch Changes

- Updated internal dependencies: `@pstdio/ui@0.24.2`, `@pstdio/sdk@0.24.0`

## 0.2.1

_2026-09-09_

### Patch Changes

- Updated internal dependencies: `@pstdio/ui@0.24.1`

## 0.2.0

_2026-09-09_

### Minor Changes

- 73ded1d: Add a theme-aware artifact gallery with persistent tabs, agent publishing, version history, rename, and delete.

### Patch Changes

- Updated internal dependencies: `@pstdio/ui@0.24.0`, `@pstdio/sdk@0.23.0`
