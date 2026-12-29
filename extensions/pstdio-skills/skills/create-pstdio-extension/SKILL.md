---
name: create-pstdio-extension
description: "Create or edit a Prompt Studio extension. Use for extension commands, hooks, schedules, templates, skills, pages, native editors, file trees, settings, themes, artifact storage, workspaces, agent harnesses, and validation."
metadata:
  version: 0.0.8
---

# Create a Prompt Studio extension

For a new extension, follow the public walkthrough first: [Write an extension](https://prompt.studio/docs/guides/extensions/authoring/). It builds a working tool with a command, a table, a page, and an install. Then return here for each decision below. The [routing index](references/extension-api.md) links the maintained contract for every API.

## Workflow

1. **Check versions.** Read the host's app version in **Help** in the dashboard, and run `pst --version`. `pst extensions check` reports the API version of the `pst` you ran, not the host's. Compare the host's extension API version with the SDK installed in the extension folder. Choose only APIs that this host supports, and declare the lowest `engines.pstdio` range your code needs. See [Check versions before choosing an API](references/extension-api.md#check-versions-before-choosing-an-api) and [API versioning](https://prompt.studio/docs/references/extensions/api-versioning/).
2. **Find or choose the source.** Edit the reusable source, never an installed copy. Choose user or repo scope before you create files. See [Scope and source location](references/scope.md) and [Installing and updating](https://prompt.studio/docs/references/extensions/manifest-and-installation/#installing-and-updating). For an existing extension, read its `package.json`, `extension.ts`, tests, and nearby patterns before editing.
3. **Choose the contribution.**
   - Commands do the work. Expose them with `cli: true` so people and agents use the same action. See [Make actions CLI-ready](https://prompt.studio/docs/guides/extensions/cli-ready-actions/).
   - Use middlewares to check or change a command call before it runs, hooks to react to events, and schedules for cron. See [Lifecycle automation](https://prompt.studio/docs/references/extensions/lifecycle-automation/).
   - Use `ctx.automation.enqueue(...)` for work that outlives a request. See [Durable work](https://prompt.studio/docs/references/extensions/durable-automation/).
   - Use `resourceKinds` for domain identity, and list what a resource offers in its `actions`.
   - Use `views` for content, `pages` for routed screens, `navigationItems` for the sidebar and `placements` for panels that stay across pages. Choose with [Pages and panels](references/pages.md).
   - Give a view `body: { kind: "composed", render }` and build it from `Table`, `Kanban`, `List`, `Tree`, `Controls`, `File`, `Chat` or `Terminal`. Put `Action`, `Live`, `Panel` and `Tabs` around them. See [Composed views](https://prompt.studio/docs/references/extensions/composed-views/).
   - Be economical with vertical space. Tabs, search, filters and actions share one row, and the host lays it out. Do not add a header or a toolbar for one or two buttons, and do not repeat the page title in the content. See [Keep to one row of controls](references/pages.md#keep-to-one-row-of-controls).
   - Use templates, skills, themes, and file icon themes for packaged static assets.
   - Use a groupable single-select field for ordinary swimlanes. For a companion row above a board, see [Tables and boards](https://prompt.studio/docs/references/extensions/tables-and-boards/#board-swimlanes) and the [offline rules](references/extension-api.md#board-lanes).
   - For workflow states on a board, return enum attributes from the collection query and own the editor through commands and a settings panel. See [Workflow states](https://prompt.studio/docs/references/extensions/workflow-states/).
   - Add harnesses and workspace types only for a new agent or workspace provider.
   - Start from a typechecked example in [Examples](references/examples.md).
4. **Store data in the right place.** Structured data goes in `ctx.storage`; extension-owned files go under `.pstdio/extension-storage/<publisher>.<name>/`. Read [Storage results and writes](references/extension-api.md#storage-results-and-writes) and [Storage and workspace APIs](references/host-storage-and-workspaces.md). Save first, then emit the change event, then return the saved value.
   - **Records are for small structured data only**: names, states, settings, links, positions, and IDs. Never put large files or large values in a record. This includes file bodies, images, base64 data, long logs, transcripts, and generated HTML.
   - The host refuses a save over a limit. One record may hold at most **256 KiB** of JSON, counting its value and shared text, list, or map. One commit may write at most **4 MiB** of JSON, counting every record in the group.
   - Store large content as a file instead: `ctx.storage.files` (blobs), `ctx.extensionFiles`, or a declared artifact mount. Keep only the file's ID or path in the record. Do not split one large value across many records to fit under the limits. See [Keep records small](references/host-storage-and-workspaces.md#keep-records-small).
5. **Wire actions and navigation.** An `Action` runs a command. Its `subject` says what it works on: the view, a row or the selected rows. Row and selection actions pass `rowId` or `rowIds`; `onRowActivate` receives the `row`. See [Native actions](references/native-actions.md) and [Table and board actions](references/extension-api.md#table-and-board-actions-receive-ids-activation-receives-the-row). Request navigation with `ctx.navigation.open(target)` and give every target an explicit page or panel.
6. **Use a webview only when no component can show the content.** Its body is `kind: "webview"`. Read [Webviews](references/webviews.md).
   For typed clients, host props, structured errors, query refresh, outcomes, and resource pages, read [Client contracts](references/client-contracts.md).
7. **Implement the smallest useful change.**
   - Keep identity in `package.json`. Export one default `defineExtension({ ... })` from `extension.ts`.
   - Use `packageAsset("./path", import.meta.url)` for every shipped file. Keep paths inside the package.
   - Use the refs returned by `define*` helpers inside one extension. For cross-extension calls, import the provider's public refs.
8. **Test and validate.** Write a focused test for new behavior. Then run only the checks that prove the change: see [Validation](references/validation.md). Use `pst extensions dev <absolute-source>` from the linked project while you work, and `pst extensions add <absolute-source> --force` for the final install test. Do not run a whole monorepo suite unless the user or the project's rules ask for it.
9. **Release notes.** If the project uses changesets or a changelog for released extensions, add an entry.

## Skills shipped by an extension

An extension's skills come from its source folder, such as `skills/<skill>/SKILL.md`. Agent folders such as `.agents/skills/` or `.claude/skills/` hold installed copies. Edit the source skill, then reinstall the extension or let `pst extensions dev` refresh it.

Installed skill folders are derived copies. Automatic workspace sync updates only files that Prompt Studio wrote and that are still unchanged; it keeps edited files and same-name files it did not write. Delete a kept file to let the next sync write the current version. `pst agents install-skills <agent-id>` installs only missing skill folders and keeps existing ones. `pst agents install-skills <agent-id> --force` replaces the folder of each enabled skill with the source and discards local edits in it. Move any edits you want to keep into the source skill first.

Links inside a skill must work after the folder is copied alone. Link files inside the skill folder with relative paths, and link central documentation with public `https://prompt.studio/docs/` URLs.

## References

- [Extension API routing index](references/extension-api.md): version checks, where each contract lives, and offline essentials.
- [Scope and source location](references/scope.md): source versus installed copies, user or repo scope, installing.
- [Storage and workspace APIs](references/host-storage-and-workspaces.md): data, files, harness state, and workspaces.
- [Pages and panels](references/pages.md): views, sections, panels, navigation, and closing.
- [Actions](references/native-actions.md): commands on views, rows and resources, and command-backed choices.
- [Webviews](references/webviews.md): bounded custom content, typed commands, and shared state.
- [Examples](references/examples.md): typechecked examples for common tools.
- [Validation](references/validation.md): targeted checks, check modes, and result shapes.
