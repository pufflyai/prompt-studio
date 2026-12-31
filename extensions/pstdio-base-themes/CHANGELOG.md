# pstdio-base-themes

## 0.46.5

_2026-12-30_

### Patch Changes

- 008183c: Update the UI components used to preview the themes. The themes do not change.
- dd9ca64: Explain what the extension adds, how to install it and where to learn more.

## 0.46.4

_2026-12-16_

### Patch Changes

- cd23000: Support the Prompt Studio 0.7 extension API.

## 0.46.3

_2026-12-13_

### Patch Changes

- e7cb127: Complete first-party extension translation catalogs, including Swedish.

## 0.46.2

_2026-12-12_

### Patch Changes

- 2e36f91: Update dashboard and standalone extension dependencies to patched versions of Zod and cross-spawn.

## 0.46.1

_2026-11-29_

### Patch Changes

- 958363f: Keep extensions available on the next host API while retaining compatibility with previously supported hosts.

## 0.46.0

_2026-11-21_

### Minor Changes

- 52fbda2: Use canonical first-party package names and concise Notes commands on migration-capable API 0.5 hosts. Remove declared global CLI shortcuts and use publisher-qualified Planner and Reports commands.

### Patch Changes

- b510245: Prepare bundled extensions for API 0.5 without dropping their existing host ranges, and return Planner, Reports and Artifacts paths and links using the host-provided owner.

  Use publisher-qualified Planner and Reports commands in shipped skills, prompts, help examples and documentation so agent instructions also work after the API 0.5 shortcut removal.

  Keep ticket page ancestry and fresh draft ignore rules on the host-provided owner, including timeline rows, pulls and workspace provisioning.

## 0.45.2

_2026-11-12_

### Patch Changes

- 93d1e74: Declare extension IDs and official harness SVG logos with Gallery Thumbnails for UI Canvas, optional Agent Reports, Themes, and unlisted Remote Workspaces.
- afd5581: Organize the Canvas catalog by purpose and consolidate navigable examples into fewer frames; make in-frame navigation the default for Canvas authoring.
- ed40a9d: Keep maintained extensions loadable across the existing and upcoming ordered-storage API hosts.

## 0.45.1

_2026-10-31_

### Patch Changes

- 8e004ed: Theme the base theme canvases from the frame's theme, including VS Code theme tokens, and move their shared gallery out of the canvas file.
- b5d3e2c: Replace Storybook preview tooling with native Canvas composition and critical Playwright checks; limit visual verification guidance to critical risks; distribute UI Canvas as an optional extension with a working-with-Canvas skill and dependency-scoped frame startup.
- 2cd86db: Improve chat activity placement and Solarized contrast and tag colors.
- 5e25e20: Accept extension API 0.3, which refuses storage records over 256 KiB and commits over 4 MiB.

## 0.45.0

_2026-10-22_

## 0.44.0

_2026-10-18_

### Patch Changes

- d3a0941: Keep extension configuration, drafts, prototypes, tickets, reports, and backups in extension-storage.
- bee67a9: Align extra theme contrast and interaction colors, support application color roles in theme assets, and add a development-only component comparison Storybook.

## 0.43.1

_2026-10-13_

## 0.43.0

_2026-10-12_

## 0.42.0

_2026-10-10_

## 0.41.0

_2026-10-08_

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
- 6efb4bf: Stop positional OpenCode message ids from moving a removed turn's attachments to another turn, and complete the host API alpha.12 migration.

## 0.35.0

_2026-09-26_

## 0.3.4

_2026-09-25_

### Patch Changes

- Updated internal dependencies: `@pstdio/sdk@0.25.0`

## 0.3.3

_2026-09-14_

### Patch Changes

- a4fa9de: Align extension Bun type definitions to 1.4.2.
- Updated internal dependencies: `@pstdio/sdk@0.24.1`

## 0.3.2

_2026-09-10_

### Patch Changes

- Updated internal dependencies: `@pstdio/sdk@0.24.0`

## 0.3.1

_2026-09-09_

### Patch Changes

- Updated internal dependencies: `@pstdio/sdk@0.23.0`

## 0.3.0

_2026-09-07_

### Minor Changes

- c84459e: Define one contribution-ID grammar (lowercase kebab-case segments separated by dots), enforce it as an error in `pst extensions check`, resolve host-published refs without owner prefixing for every contribution kind, rename first-party ids to the grammar (extension API 1.0.0-alpha.6), and migrate stored automation scopes, runs, schedule and skill preferences to the renamed ids.
- 99d8075: Revise workbench composition, package delivery, navigation, typed controls, and placement lifecycle across the extension API.

### Patch Changes

- 01911e8: Add typed workbench pages, panels, locations, regions, and navigation validation.
- Updated internal dependencies: `@pstdio/sdk@0.22.0`

## 0.2.9

_2026-08-27_

### Patch Changes

- 5329cb7: Replace overlapping extension UI contracts with alpha.4 views, placements, navigation, and shared workflow statuses.
- 40e4fd6: Add provider-backed workspace creation.
- 545d925: Add stable workbench views and migrate extension navigation.
- 82138c3: Update the Bun toolchain requirement to 1.3.14.
- Updated internal dependencies: `@pstdio/sdk@0.21.0`

## 0.2.8

_2026-08-25_

### Patch Changes

- Updated internal dependencies: `@pstdio/sdk@0.20.0`

## 0.2.7

_2026-08-24_

### Patch Changes

- Updated internal dependencies: `@pstdio/sdk@0.19.0`

## 0.2.6

_2026-08-21_

### Patch Changes

- de6a77b: Version the extension API as `1.0.0-alpha.1` and refuse extensions that declare a different version or a range.
- 62aedfb: Make composition the sole owner of panel placement and expose placement-aware panel queries.
- Updated internal dependencies: `@pstdio/sdk@0.18.0`

## 0.2.5

_2026-08-13_

### Patch Changes

- Updated internal dependencies: `@pstdio/sdk@0.17.0`

## 0.2.4

_2026-07-28_

### Patch Changes

- Updated internal dependencies: `@pstdio/sdk@0.16.0`

## 0.2.3

_2026-07-09_

### Patch Changes

- ab0193c: Rename bundled core extensions to Prompt Studio labels and stabilize provision hooks.
- Updated internal dependencies: `@pstdio/sdk@0.15.0`

## 0.2.2

_2026-06-28_

### Patch Changes

- Updated internal dependencies: `@pstdio/sdk@0.14.0`

## 0.2.1

_2026-06-23_

### Patch Changes

- aa22c92: Limit image diff preview payloads, ignore invalid image preview sources, and map image files to the Seti image icon.
- Updated internal dependencies: `@pstdio/sdk@0.13.2`

## 0.2.0

_2026-06-17_

### Minor Changes

- d8383a9: Extensions can contribute file icon themes that render in workbench file trees. New `pstdio-base-themes` extension ships Monokai, Solarized Light/Dark, Dracula, and the Seti file icon theme (the default for file trees); appearance themes/icons were removed from `extension-lab`. The theme picker now groups entries by light/dark.

### Patch Changes

- d8383a9: Align chat, diff, avatar, badge, tag, and Monaco editor colors with active theme tokens.
