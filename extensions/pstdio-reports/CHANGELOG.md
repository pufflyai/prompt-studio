# pstdio-reports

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

- 958363f: Keep extensions available on the next host API while retaining compatibility with previously supported hosts.
- 64c1869: Saving a report reuses unchanged attachments and the existing Markdown body. Repeated saves no longer create and delete a copy of every file.

## 0.47.0

_2026-11-21_

### Minor Changes

- 52fbda2: Use canonical first-party package names and concise Notes commands on migration-capable API 0.5 hosts. Remove declared global CLI shortcuts and use publisher-qualified Planner and Reports commands.

### Patch Changes

- b510245: Prepare bundled extensions for API 0.5 without dropping their existing host ranges, and return Planner, Reports and Artifacts paths and links using the host-provided owner.

  Use publisher-qualified Planner and Reports commands in shipped skills, prompts, help examples and documentation so agent instructions also work after the API 0.5 shortcut removal.

  Keep ticket page ancestry and fresh draft ignore rules on the host-provided owner, including timeline rows, pulls and workspace provisioning.

- e4c5f68: Use resource Activity for ticket history, note discussion, implementation and review handoffs, while preserving historical report references and evidence.

## 0.46.1

_2026-11-12_

### Patch Changes

- 93d1e74: Declare extension IDs and official harness SVG logos with Gallery Thumbnails for UI Canvas, optional Agent Reports, Themes, and unlisted Remote Workspaces.
- ed40a9d: Keep maintained extensions loadable across the existing and upcoming ordered-storage API hosts.

## 0.46.0

_2026-10-31_

### Minor Changes

- 2ff78f4: Add shared keyboard actions and contextual targets across core extensions and repository tools, with G R for Scribble navigation.
- 4eeef83: Keep extension files in the full-ID `.pstdio/extension-storage/pstdio.<name>/` folder; earlier name-only folders are not read.

### Patch Changes

- 54422e2: Keep report numbers current after offline sync and resolve their old numbers as aliases.
- 5e25e20: Store each report body as a file next to its evidence, so reports with long pasted logs stay under the 256 KiB record limit.
- 5e25e20: Accept extension API 0.3, which refuses storage records over 256 KiB and commits over 4 MiB.
- 16d0979: Use core record IDs in Planner, Reports, Notes and Artifacts and preserve stable migration imports.

## 0.45.0

_2026-10-22_

### Patch Changes

- 1f3d64e: Let Planner and Reports migrate their own legacy templates with public storage helpers, and remove the template migration from core.

## 0.44.0

_2026-10-18_

### Patch Changes

- d3a0941: Keep extension configuration, drafts, prototypes, tickets, reports, and backups in extension-storage.
- 191998c: Link the use-reports skill to the public Reports and extension storage docs.

## 0.43.1

_2026-10-13_

## 0.43.0

_2026-10-12_

## 0.42.0

_2026-10-10_

## 0.41.0

_2026-10-08_

### Patch Changes

- f130437: Rewrite the extension READMEs and Planner docs for the new Docs tab on prompt.studio.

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

## 0.6.2

_2026-09-25_

### Patch Changes

- Updated internal dependencies: `@pstdio/sdk@0.25.0`

## 0.6.1

_2026-09-14_

### Patch Changes

- a4fa9de: Align extension Bun type definitions to 1.4.2.
- Updated internal dependencies: `@pstdio/sdk@0.24.1`

## 0.6.0

_2026-09-10_

### Minor Changes

- 7d7d794: Allocate extension resource identities and restore mutation events, queue recovery, and webview reuse.

### Patch Changes

- Updated internal dependencies: `@pstdio/sdk@0.24.0`

## 0.5.1

_2026-09-09_

### Patch Changes

- Updated internal dependencies: `@pstdio/sdk@0.23.0`

## 0.5.0

_2026-09-07_

### Minor Changes

- c84459e: Define one contribution-ID grammar (lowercase kebab-case segments separated by dots), enforce it as an error in `pst extensions check`, resolve host-published refs without owner prefixing for every contribution kind, rename first-party ids to the grammar (extension API 1.0.0-alpha.6), and migrate stored automation scopes, runs, schedule and skill preferences to the renamed ids.
- 99d8075: Revise workbench composition, package delivery, navigation, typed controls, and placement lifecycle across the extension API.

### Patch Changes

- 01911e8: Add typed workbench pages, panels, locations, regions, and navigation validation.
- Updated internal dependencies: `@pstdio/sdk@0.22.0`

## 0.4.0

_2026-08-27_

### Minor Changes

- d7a5b16: Move template content and editing workflows from core into owning extensions.

### Patch Changes

- 5329cb7: Replace overlapping extension UI contracts with alpha.4 views, placements, navigation, and shared workflow statuses.
- 40e4fd6: Add provider-backed workspace creation.
- 545d925: Pass command and middleware parameters as the second handler argument across the extension API.
- 545d925: Add stable workbench views and migrate extension navigation.
- 82138c3: Update the Bun toolchain requirement to 1.3.14.
- Updated internal dependencies: `@pstdio/sdk@0.21.0`

## 0.3.2

_2026-08-25_

### Patch Changes

- Updated internal dependencies: `@pstdio/sdk@0.20.0`

## 0.3.1

_2026-08-24_

### Patch Changes

- Updated internal dependencies: `@pstdio/sdk@0.19.0`

## 0.3.0

_2026-08-21_

### Minor Changes

- d34a989: Add stable report read and persistence contracts for implementation and review handoffs.

### Patch Changes

- e2b8668: rewrite documentation, skills, and templates in plain technical English
- de6a77b: Version the extension API as `1.0.0-alpha.1` and refuse extensions that declare a different version or a range.
- 62aedfb: Make composition the sole owner of panel placement and expose placement-aware panel queries.
- Updated internal dependencies: `@pstdio/sdk@0.18.0`

## 0.2.0

_2026-08-13_

### Minor Changes

- b4daee0: Add explicit, non-overwriting change request and review report workflows with no default report template.

### Patch Changes

- Updated internal dependencies: `@pstdio/sdk@0.17.0`

## 0.1.2

_2026-07-28_

### Patch Changes

- Updated internal dependencies: `@pstdio/sdk@0.16.0`

## 0.1.1

_2026-07-09_

### Patch Changes

- 1597b7c: Add workspace reports for agent handoff artifacts.
- 1597b7c: Load default report bodies from registered templates instead of an inline fallback.
- Updated internal dependencies: `@pstdio/sdk@0.15.0`
