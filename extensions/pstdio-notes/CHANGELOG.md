# pstdio-notes

## 0.48.0

_2026-12-30_

### Minor Changes

- 8841156: Pages use less vertical space. The tabs of a page, its search, filters and buttons share one row.

### Patch Changes

- 487095f: Compose controls and panels with their views. Keep extension actions out of workbench chrome while retaining clicked-resource actions and keyboard access.
- 487095f: Compose native view layouts in each extension and use the shared React entry lifecycle for Planner settings, milestones and Needs attention. Existing commands, routes and saved views keep their identities.

## 0.47.7

_2026-12-23_

### Patch Changes

- 2f3a42a: Show notes sooner in the link picker and command palette, including while typing a word that matches no note title.

## 0.47.6

_2026-12-19_

### Patch Changes

- 14f511e: Show note edits that agents or other tools write to note files on disk in the open note, its tab title and the Notes tree without a reload.

## 0.47.5

_2026-12-16_

### Patch Changes

- cd23000: Support the Prompt Studio 0.7 extension API.

## 0.47.4

_2026-12-13_

### Patch Changes

- e7cb127: Complete first-party extension translation catalogs, including Swedish.

## 0.47.3

_2026-12-12_

### Patch Changes

- 2e36f91: Update dashboard and standalone extension dependencies to patched versions of Zod and cross-spawn.
- 7ca2b00: Rename notes and folders in the navigation tree, name new items inline, and keep the destination folder open.

## 0.47.2

_2026-11-30_

### Patch Changes

- 26ad591: Start typing in a new note while the Notes sidebar refreshes.

## 0.47.1

_2026-11-29_

### Patch Changes

- 958363f: Keep extensions available on the next host API while retaining compatibility with previously supported hosts.
- 68646d4: Keep Notes rename and Planner launch recovery attached to their original resource and preserve confirmed results after a missed response.

## 0.47.0

_2026-11-21_

### Minor Changes

- 52fbda2: Use canonical first-party package names and concise Notes commands on migration-capable API 0.5 hosts. Remove declared global CLI shortcuts and use publisher-qualified Planner and Reports commands.
- e4c5f68: Use resource Activity for ticket history, note discussion, implementation and review handoffs, while preserving historical report references and evidence.

### Patch Changes

- b510245: Prepare bundled extensions for API 0.5 without dropping their existing host ranges, and return Planner, Reports and Artifacts paths and links using the host-provided owner.

  Use publisher-qualified Planner and Reports commands in shipped skills, prompts, help examples and documentation so agent instructions also work after the API 0.5 shortcut removal.

  Keep ticket page ancestry and fresh draft ignore rules on the host-provided owner, including timeline rows, pulls and workspace provisioning.

- 468076b: Move resource pages between panels, keep resource creation in the receiving tabs, open resource links as Side previews, and unify Main page and tab headers.
- 14dd9d4: Preserve note access metadata when opening notes so delayed resource resolution does not reload the editor.
- 2598580: Resolve linked notes to their page and editor with the current file access.
- 3539553: Hide empty system notices and use normal widget controls, simplify extension navigation, keep GitHub internal, install Terminal for Coding, and remove Activity from Notes.

## 0.46.1

_2026-11-12_

### Patch Changes

- be79dba: Create notes immediately from the command palette and respect bound palette arguments.
- 93d1e74: Declare extension IDs and official harness SVG logos with Gallery Thumbnails for UI Canvas, optional Agent Reports, Themes, and unlisted Remote Workspaces.
- ebdce53: Use public shared-text providers for Notes and Planner while preserving titles and stable source identity.
- 56b3d3e: Clicking Notes in the sidebar now only expands or collapses the note list; it no longer opens the Notes page.
- ed40a9d: Keep maintained extensions loadable across the existing and upcoming ordered-storage API hosts.
- 6f5315d: Open notes without reloading the project sidebar on each selection, while preserving resource-dependent document navigation updates. Show a document skeleton while notes and ticket documents load.

  Keep the live note editor open when its title changes, without re-reading the document.

## 0.46.0

_2026-10-31_

### Minor Changes

- 2ff78f4: Add shared keyboard actions and contextual targets across core extensions and repository tools, with G R for Scribble navigation.
- 2ff78f4: Add one default shortcut per resource creation and navigation action through existing UI flows.
- 4eeef83: Keep extension files in the full-ID `.pstdio/extension-storage/pstdio.<name>/` folder; earlier name-only folders are not read.

### Patch Changes

- b86f345: Add Home above Sessions, keep project navigation stable when entering and leaving tickets, place the mode return first in subnavigation content, and remove the desktop project breadcrumb button.
- 055ad0a: Offer New note in the Notes page menu and placeholder and make the Notes navigation root open its page.
- 4eeef83: Require extension API 0.2 or newer, because the chat link support uses resource-kind APIs that API 0.1.7 hosts do not have.
- 5e25e20: Accept extension API 0.3, which refuses storage records over 256 KiB and commits over 4 MiB.
- 16d0979: Use core record IDs in Planner, Reports, Notes and Artifacts and preserve stable migration imports.

## 0.45.0

_2026-10-22_

### Patch Changes

- d16f2d1: Open note paths from chat in the note editor, with the note title on the link.
- 94321b6: Declare Note and Artifact actions once for consistent resource menus.

## 0.44.0

_2026-10-18_

### Patch Changes

- d3a0941: Keep extension configuration, drafts, prototypes, tickets, reports, and backups in extension-storage.

## 0.43.1

_2026-10-13_

## 0.43.0

_2026-10-12_

### Minor Changes

- 50dc299: Add searchable nested Notes with uniquely named folders, immediate creation, first-save titles stored in Markdown front matter, persistent subtree dragging, tab actions, and deletion-safe refreshes, confirmed deletion and optimistic rename and removal, hide Workspaces by default, keep nested context menus beside their items, and reduce sidenav footer spacing.

## 0.42.0

_2026-10-10_

### Patch Changes

- c7713f3: Show assigned shortcuts under extension names, add main navigation and creation defaults with matching command palette hints, let idle navigation labels use the space released by hidden actions, and avoid unused schema snapshot extraction at startup.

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
- 5208194: Add Sidenav levels for pages, keep header rows and pinned rows visible inside levels, and give Notes and Sessions their own lists.

## 0.38.0

_2026-09-29_

## 0.37.0

_2026-09-29_

### Patch Changes

- 3985985: The Notes navigation entry shows only its title.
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
- ccbf130: Require the SDK release that provides conversation recovery and view data events.

## 0.35.0

_2026-09-26_

## 0.2.0

_2026-09-25_

### Minor Changes

- 1e6777b: Add repository-backed Markdown notes with independent titles, sidebar navigation, and a rename action.

### Patch Changes

- Updated internal dependencies: `@pstdio/sdk@0.25.0`
