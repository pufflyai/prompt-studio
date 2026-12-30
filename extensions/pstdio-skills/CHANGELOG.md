# Prompt Studio Skills

## 0.47.0

_2026-12-30_

### Minor Changes

- 8841156: The skill for building extensions teaches views made of components, pages with sections, and panels. It asks agents to keep headers to one row.

### Patch Changes

- 487095f: Teach extension authors to compose native views and React views in the packaged examples, and list the API version these helpers need.
- 487095f: Compose controls and panels with their views. Keep extension actions out of workbench chrome while retaining clicked-resource actions and keyboard access.
- dd9ca64: Point extension authors to the current documentation, including the new guide for adding buttons and panels to a view, and describe what the extension contains.
- fba6234: Give extension authors only the current steps, without instructions for moving from older releases, and recommend saved records over the deprecated storage collections.

## 0.46.8

_2026-12-19_

### Patch Changes

- 8948cd7: Explain how to add a read-only companion lane to a board.
- 85eedff: Show `pst` in extension help and examples and preserve earlier resource links in sessions and channels.
- 14f511e: Explain how an extension refreshes its views when agents edit artifact mount files directly.

## 0.46.7

_2026-12-16_

### Patch Changes

- cd23000: Support the Prompt Studio 0.7 extension API.

## 0.46.6

_2026-12-14_

### Patch Changes

- eeb06d9: Remove Agent Reports from the catalog, onboarding and extension packs while keeping saved evidence intact.

## 0.46.5

_2026-12-13_

### Patch Changes

- e7cb127: Complete first-party extension translation catalogs, including Swedish.

## 0.46.4

_2026-12-12_

### Patch Changes

- 2e36f91: Update dashboard and standalone extension dependencies to patched versions of Zod and cross-spawn.
- 02e7e34: The extension skill explains when to keep a view preference on the device with the `device` scope.
- da0bbfe: Point agents to `pst pstdio.planner start-work` and ticket Activity hand-ins instead of Planner's removed attempt and report commands. Git hand-ins name exact commit SHAs; work without Git omits the revision.

## 0.46.3

_2026-12-08_

### Patch Changes

- 9f82cb0: Point extension authors to Extension Lab’s repository-local source.

## 0.46.2

_2026-11-30_

### Patch Changes

- eacfba7: Build a custom Home from hosted theme-aware ideas or ask an agent for project-specific suggestions, see quotas in project navigation, open Social radar sections as peer tabs, comment on selected text in tickets, follow resource links in Side, and default supported harnesses to Medium reasoning.

  Project Timeline starts hidden in Planner. You can show it from the sidebar’s **Hide/show items** menu.

  Add tags from the top of Ticket tags and find new tags there. Reset clears unsaved tags and inline edits.

## 0.46.1

_2026-11-29_

### Patch Changes

- 958363f: Keep extensions available on the next host API while retaining compatibility with previously supported hosts.
- 7afa556: Make session cleanup reads reliable, expose conversation exports and Planner template provenance and reset, and document failure-preserving CLI pipelines.

## 0.46.0

_2026-11-21_

### Minor Changes

- 52fbda2: Use canonical first-party package names and concise Notes commands on migration-capable API 0.5 hosts. Remove declared global CLI shortcuts and use publisher-qualified Planner and Reports commands.
- e4c5f68: Use resource Activity for ticket history, note discussion, implementation and review handoffs, while preserving historical report references and evidence.

### Patch Changes

- 6df8aac: Clarify committed-candidate validation, reuse of unchanged passing checks, and refreshing skills with a compatible installed host.
- b510245: Prepare bundled extensions for API 0.5 without dropping their existing host ranges, and return Planner, Reports and Artifacts paths and links using the host-provided owner.

  Use publisher-qualified Planner and Reports commands in shipped skills, prompts, help examples and documentation so agent instructions also work after the API 0.5 shortcut removal.

  Keep ticket page ancestry and fresh draft ignore rules on the host-provided owner, including timeline rows, pulls and workspace provisioning.

- a0fb3f5: Keep action errors local and dismissible, show system notices in the status bar, and represent workspace readiness in the conversation controls.
- 7a29611: Configure an ordinary project default page and public resource openers; let tools own workspace presentation and remove the alpha presentation aliases.

## 0.45.2

_2026-11-12_

### Patch Changes

- 5c1e728: Provide the existing project Home page as a default project-local extension using public navigation, recently opened resources with session status, and setup recovery. Each project owns editable Home source under `.pstdio/extensions/pstdio-home/`; setup preserves its customizations.
- 93d1e74: Declare extension IDs and official harness SVG logos with Gallery Thumbnails for UI Canvas, optional Agent Reports, Themes, and unlisted Remote Workspaces.
- f26039d: Restore focused title editing, reliable retained notes, bounded presence avatars, Cloud connection and preparation feedback, pending conversations, and native menus that preserve drafts across floating and attached presentation.
- ed40a9d: Keep maintained extensions loadable across the existing and upcoming ordered-storage API hosts.
- 547e56b: Keep Canvas and Lab state in ordered record fields, migrate retained shared content, and document explicit collaborative text and paged logs.

## 0.45.1

_2026-10-31_

### Patch Changes

- fbadf1a: Document tabless pages, independent panel views and guarded viewer navigation for extension authors.
- 4eeef83: Keep extension files in the full-ID `.pstdio/extension-storage/pstdio.<name>/` folder; earlier name-only folders are not read.
- 5e25e20: Tell extension authors to keep storage records small and store large content as files, because 0.46 refuses records over 256 KiB and commits over 4 MiB; the Scribble example now saves note bodies as files.
- 09e0703: Document collection badge actions and their required host API in the extension authoring skill.
- 2d863cb: Document public editing sessions and atomic extension save commands.
- 4cc9445: Remove obsolete board drag settings from Planner and Extension Lab.

## 0.45.0

_2026-10-22_

### Patch Changes

- d91aa48: Document typed page params and shared webview preferences for extension authors.

## 0.44.0

_2026-10-18_

### Patch Changes

- 62858a9: Move Planner sessions, workflow settings, board declarations, and the shared filter to the published replacement APIs.
- d3a0941: Keep extension configuration, drafts, prototypes, tickets, reports, and backups in extension-storage.
- 191998c: Route extension authoring skills to the public docs, label version-dependent APIs, and give targeted checks.
- 034ffb2: Document typed webview clients and shared resource contracts for SDK 0.44 extension authors.

## 0.43.1

_2026-10-13_

### Patch Changes

- 94ce006: Tell agents how to run the desktop app's pst by its full path when the shell cannot find the pst command.

## 0.43.0

_2026-10-12_

### Patch Changes

- 7ba285b: Load command-backed workspace choices in standalone and nested forms.

## 0.42.0

_2026-10-10_

### Patch Changes

- 0c30940: Accept Codex 0.157.0, Claude Code 2.1.203 and OpenCode 1.0.175 and newer, and explain why an older or broken CLI is unavailable.

## 0.41.0

_2026-10-08_

### Patch Changes

- 42d62b5: Delete unused ticket workspaces, mark tickets done on merge, and replace workspace archiving with deletion.
- 7b1d280: Document command-backed setting options in the create-pstdio-extension skill.
- d20bd9a: Document declared clipboard writes and guest copy buttons for extension authors.
- 913c1c2: The extension API and CLI skill references describe view filter rules, multi-level sorts, and shared data table views.

## 0.40.0

_2026-10-02_

## 0.39.0

_2026-09-30_

### Minor Changes

- 266e1fd: Declare the extension API as the caret range `^0.1.0` instead of a list of alpha versions.
- 5208194: Add Sidenav levels for pages, keep header rows and pinned rows visible inside levels, and give Notes and Sessions their own lists.

### Patch Changes

- 017dd2c: Document shared project board view commands and extension ownership.
- e367ed1: Restore archived tickets with `pst tickets unarchive` or the Unarchive action in the ticket header; ticket menus offer Archive only on active tickets and Unarchive only on archived ones.
- db7d5fb: Let Run attempt choose the workspace type and base branch again, like Create workspace; the `base` param moved into `workspace`.
- cee29e1: Validate workspace provider params before creating environments.
- a59662f: Document native view actions and command-backed parameter choices.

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

- 94098f1: Add typechecked resource-reviewer examples and practical extension composition, webview, and validation guidance.
- 42a6b1b: Declare conversation recovery and view dependencies for the next host API.
- 8a924d0: Use workspace APIs for project files, notes, reports, and ticket workflows.
- eca8486: Describe repo-scoped extensions and project guidance in terms of the project folder instead of linked repositories.
- 6efb4bf: Stop positional OpenCode message ids from moving a removed turn's attachments to another turn, and complete the host API alpha.12 migration.
- 75b1992: Link tickets to shared workspaces and sessions from the CLI.

## 0.35.0

_2026-09-26_

## 0.4.5

_2026-09-26_

### Patch Changes

- e5e9c17: Document durable automation for extension authors.

## 0.4.4

_2026-09-25_

### Patch Changes

- fbb0c3e: Adopt explicit handler navigation and resource removal reporting in first-party extensions.
- 979a962: Add isolated extension smoke checks, browser setup through bundled Bun, and host diagnostics.
- Updated internal dependencies: `@pstdio/sdk@0.25.0`

## 0.4.3

_2026-09-14_

### Patch Changes

- a4fa9de: Align extension Bun type definitions to 1.4.2.
- Updated internal dependencies: `@pstdio/sdk@0.24.1`

## 0.4.2

_2026-09-10_

### Patch Changes

- Updated internal dependencies: `@pstdio/sdk@0.24.0`

## 0.4.1

_2026-09-09_

### Patch Changes

- Updated internal dependencies: `@pstdio/sdk@0.23.0`

## 0.4.0

_2026-09-07_

### Minor Changes

- c84459e: Define one contribution-ID grammar (lowercase kebab-case segments separated by dots), enforce it as an error in `pst extensions check`, resolve host-published refs without owner prefixing for every contribution kind, rename first-party ids to the grammar (extension API 1.0.0-alpha.6), and migrate stored automation scopes, runs, schedule and skill preferences to the renamed ids.
- 99d8075: Revise workbench composition, package delivery, navigation, typed controls, and placement lifecycle across the extension API.

### Patch Changes

- 05d1699: Open the dashboard on the API's own origin and remove the separate dashboard server and its `--dashboard-port` option.
- 1d30451: Document four existing host surfaces in the create-pstdio-extension skill: the `textRenderer` byte-preservation escape, mode navigation via `workbenchCommands.switchMode`, runtime contribution inspection, and the per-extension layout reset command
- 99d8075: Fix page panel closing and explicit navigation; validate public extension examples and authoring guidance.
- 8838c64: Add project-owned file and resource capabilities to dashboard extension webviews.
- 99d8075: Replace hybrid pages with separate static and resource pages, explicit parents, and panels that follow the selected resource when closing tabs.
- 99d8075: Replace the placement lifecycle flags with one explicit model: static items declare `presence`, resource bindings require `cardinality` and own their Add panel `add` action, page slots use `openOn: "page-resource"`, keybindings execute navigation `action` values, and region size policy moves to mode and host `regionSettings`.
- 01911e8: Add typed workbench pages, panels, locations, regions, and navigation validation.
- 6c42fb6: Expose host-managed extension upgrades through the CLI.
- 92c0967: Preserve untouched Markdown source and let users wrap table rows.
- 99d8075: Unify Core and extension view authoring, compose Sidenav placements as vertical sections, move Lab and Tickets onto canonical page navigation, hide template settings without a provider, keep new tabs at the right edge, and render one tab status glyph.
- 1d30451: Add a mount-scoped `artifacts.read` webview capability with typed client reads (list, readText, imageUrl), host-enforced mount confinement, size limits, a raster-image allowlist, and short-lived signed image URLs
- Updated internal dependencies: `@pstdio/sdk@0.22.0`

## 0.3.5

_2026-08-27_

### Patch Changes

- 5329cb7: Replace overlapping extension UI contracts with alpha.4 views, placements, navigation, and shared workflow statuses.
- 40e4fd6: Add provider-backed workspace creation.
- d7a5b16: Move template content and editing workflows from core into owning extensions.
- d7a5b16: Add extension package files, host state, safe worktree cleanup, and scoped repository files.
- 545d925: Pass command and middleware parameters as the second handler argument across the extension API.
- 545d925: Add stable workbench views and migrate extension navigation.
- 82138c3: Update the Bun toolchain requirement to 1.3.14.
- Updated internal dependencies: `@pstdio/sdk@0.21.0`

## 0.3.4

_2026-08-25_

### Patch Changes

- Updated internal dependencies: `@pstdio/sdk@0.20.0`

## 0.3.3

_2026-08-24_

### Patch Changes

- b6ab04a: Use the new Prompt Studio slogan in product metadata and the built-in Prompt Studio skill.
- Updated internal dependencies: `@pstdio/sdk@0.19.0`

## 0.3.2

_2026-08-21_

### Patch Changes

- 8b7adf9: Teach the extension authoring skill the composition contracts: panels declare docked regions, resource kinds own slots, and modes place them through recipes
- e2b8668: rewrite documentation, skills, and templates in plain technical English
- de6a77b: Version the extension API as `1.0.0-alpha.1` and refuse extensions that declare a different version or a range.
- b0457fc: Add explicit event-driven refresh contracts for native extension renderers.
- 86f01d9: Remove unwired extension renderer surfaces and legacy navigation metadata.
- 62aedfb: Make composition the sole owner of panel placement and expose placement-aware panel queries.
- Updated internal dependencies: `@pstdio/sdk@0.18.0`

## 0.3.1

_2026-08-13_

### Patch Changes

- e66bcae: Validate extension dashboard capability compatibility during extension checks.
- 0ade6ec: Document the watch-based extension development workflow.
- 7bf5d83: Warn when extension panels use empty eligibleLocations and document panel role choices for extension authors.
- b4daee0: Add explicit, non-overwriting change request and review report workflows with no default report template.
- Updated internal dependencies: `@pstdio/sdk@0.17.0`

## 0.3.0

_2026-07-28_

### Minor Changes

- 43a57b9: Rename the data renderer API to kanban renderer and adopt the saved-view Kanban design.
- da4ea62: Rename Sidebar to Sidenav and add persistent Sidenav visibility and ordering
- b4b601b: Unify Workbench panel authoring, presentation, navigation, and persistence APIs

### Patch Changes

- f0c6bbf: Fix OpenCode skill status guidance and interactive question responses
- 73bc10c: Preserve mode-owned layouts while switching panels without resetting project chrome.
- 2cd0050: Extract planner automation into a repository extension and derive work activity from live sessions.
- 8d7d899: Rename the default "Ready" board status to "TODO" and color it purple
- 9c5337a: formalize extension roles and persist project-scoped workbench navigation
- 1014f2f: Carry recovery and validation steps in shipped messages and skills instead of pointing at repository-only files
- Updated internal dependencies: `@pstdio/sdk@0.16.0`

## 0.2.5

_2026-07-09_

### Patch Changes

- ab0193c: Rename bundled core extensions to Prompt Studio labels and stabilize provision hooks.
- ab0193c: Clarify extension install validation so global smoke tests install dependencies instead of using `--skip-install`.
- Updated internal dependencies: `@pstdio/sdk@0.15.0`

## 0.2.4

_2026-06-28_

### Patch Changes

- Updated internal dependencies: `@pstdio/sdk@0.14.0`

## 0.2.3

_2026-06-16_

### Patch Changes

- 2cbc762: Rewrite the planner ticket skills around the real model: tickets are planner extension resources driven by `pst tickets …` (the same commands as the dashboard board and command palette), not a "legacy CLI". Drops the false legacy/planner-resource dichotomy, makes the CLI the primary path with the `write`/`pull` → edit → `save` draft loop, aligns the skills with the ticket templates (priority/type are tags, acceptance lives in the template), corrects the stale flags in the pstdio CLI reference, and aligns the lab skill's folder/name identity.
- 2cbc762: Fix skill SKILL.md frontmatter so `metadata` is a map; the previous sequence form was rejected by the Codex and Claude Code skill loaders.
- Updated internal dependencies: `@pstdio/sdk@0.13.1`

## 0.2.2

_2026-06-14_

### Patch Changes

- Updated internal dependencies: `@pstdio/sdk@0.13.0`

## 0.2.1

_2026-06-11_

### Patch Changes

- fcc68a9: Clarify extension authoring guidance for data-renderer sidebar entries.
- fcc68a9: Move planner-owned translations into the planner extension and capitalize Harness terminology.
- bb253f4: Document the harness contribution point (lifecycle contract, namespaced ids, reattach) in the create-pstdio-extension reference.
- Updated internal dependencies: `@pstdio/sdk@0.12.0`

## 0.2.0

_2026-06-09_

### Minor Changes

- 6de1f50: Split shared pstdio skills into a dedicated default extension.

### Patch Changes

- 6f35233: Update bundled skills and prompts for pst command usage and extension ticket workflows.
- Updated internal dependencies: `@pstdio/sdk@0.11.0`

## 0.1.0

_2026-06-07_

Initial release.
