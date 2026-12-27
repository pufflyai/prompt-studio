# Extension API routing index

Use this page to find the maintained contract for each authoring decision. The public pages below are the authority for behavior. The type declarations in the `@pstdio/sdk` package installed next to your extension are the authority for exact signatures. The offline essentials at the end cover rules that agents often get wrong.

## Check versions before choosing an API

Three version numbers matter. They can differ, and a package number does not tell you the API version.

| Number | What it describes | How to read it |
| --- | --- | --- |
| App or CLI version | The Prompt Studio release that runs the host | **Help** at the bottom of the dashboard sidebar shows the running host; `pst --version` shows the `pst` you ran |
| SDK package version | The `@pstdio/sdk` package your extension compiles against | `version` in `node_modules/@pstdio/sdk/package.json` |
| Extension API version | The contract a host accepts in `engines.pstdio` | `pst extensions check` prints the version of the `pst` you ran; the SDK exports its own as `EXTENSION_API_VERSION` |

Before you write code:

1. Read the host's app version in **Help** at the bottom of the dashboard sidebar. The [versions table](https://prompt.studio/docs/references/extensions/api-versioning/#versions-in-current-releases) maps it to an extension API version; for example, 0.43.1 provides API 0.1.6.
2. Run `pst --version`. If it differs from the host's app version, `pst` checks use a different API version than the host does.
3. Compare with `EXTENSION_API_VERSION` from the SDK installed next to your extension. If it is newer than the host's API, install the SDK release that matches the host, such as `@pstdio/sdk@0.43.1`, or update Prompt Studio. Do not use an API the host does not have.
4. Declare `engines.pstdio` as a caret range that starts at the lowest API version your code needs, such as `^0.1.0`. Never widen the range only to silence a check. A range is a promise that the extension works on that API.

In `pst extensions check --json`, `versions.extensionApi` is always the API version of the `pst` you ran, never the host's. A source check compares your range with that version. After an install, `pst extensions check` asks the host, which checks the range with its own version; trust its `extension_manifest_unsupported_api_version` diagnostic. [App, SDK, and extension API versions](https://prompt.studio/docs/references/extensions/api-versioning/#app-sdk-and-extension-api-versions) explains how to align them.

### APIs that depend on the version

| API | Availability | On an older host |
| --- | --- | --- |
| `storage.kinds` with `ctx.storage.records.get`, `query` and `commit` | API 0.7 with the SQLite pilot | Use the storage API from the installed SDK. |
| `ctx.storage.collection(name)` | Through API 0.6, deprecated from 0.2 | Check the collection methods in your installed SDK. |
| `ctx.storage.records.read` with revision-based writes | APIs 0.2 through 0.6 | API 0.1 uses collections. |
| `ctx.extensionFiles` root | API 0.1: `.pstdio/ext/<publisher>.<name>/`. API 0.2 (0.44, 0.45): `.pstdio/extension-storage/<package-name>/.publishers/<publisher>/`. From 0.46: `.pstdio/extension-storage/<publisher>.<name>/`. | Use relative paths only; the methods are the same. |
| `statuses` contributions (`defineStatuses`) | Deprecated from API 0.1.3. Removed on `main`, so the release after 0.43.x no longer has it. | Do not add new ones. Return enum attributes from the query instead. |
| Setting `options` loaded from a command | API 0.1.2 and newer. | Use fixed `enum` choices. |
| `boardLanes` | API 0.6.7 and newer, with a host and SDK that both support board lanes. | Keep the ordinary board. |
| `composeView`, `defineComponentView`, `renderView`, `Action`, `Panel`, and `Live` from `@pstdio/sdk/extensions/components` | API `^0.7.0` with the first SDK and host release that exports this module, or a newer one. | Use `defineView`, `defineViewMenu`, and command `menus`. |
| `CollectionBadgeItem.action` | Planned for API 0.3.0 (Prompt Studio 0.46). | Use the page-only `target`, deprecated when `action` becomes available. |

[API versioning](https://prompt.studio/docs/references/extensions/api-versioning/) explains ranges and breaking changes. [Scoped checks and versions](https://prompt.studio/docs/references/extensions/manifest-and-installation/#scoped-checks-and-versions) explains what each check compares.

## Route each decision

| Decision | Public contract | Bundled help |
| --- | --- | --- |
| Supply a companion lane on a kanban view | [Contribution API](https://prompt.studio/docs/references/extensions/contribution-api/) | [Board lanes](#board-lanes) |
| Build a first working extension | [Write an extension](https://prompt.studio/docs/guides/extensions/authoring/) | [Examples](examples.md) |
| Package fields, IDs, and `engines.pstdio` | [Package manifest](https://prompt.studio/docs/references/extensions/manifest-and-installation/#package-manifest), [IDs and scopes](https://prompt.studio/docs/references/extensions/manifest-and-installation/#ids-and-scopes) | This page |
| Where the source lives, user or repo scope, installing | [Installing and updating](https://prompt.studio/docs/references/extensions/manifest-and-installation/#installing-and-updating), [Developing a repo-scoped extension](https://prompt.studio/docs/references/extensions/manifest-and-installation/#developing-a-repo-scoped-extension) | [Scope and source](scope.md) |
| Commands, parameters, and CLI parity | [Commands](https://prompt.studio/docs/references/extensions/command-and-process-api/#commands), [CLI contributions](https://prompt.studio/docs/references/extensions/command-and-process-api/#cli-contributions), [Make actions CLI-ready](https://prompt.studio/docs/guides/extensions/cli-ready-actions/) | This page |
| Choices loaded by a command, toolbar actions | [Command-backed choices](https://prompt.studio/docs/references/extensions/command-and-process-api/#command-backed-choices), [Native view toolbar actions](https://prompt.studio/docs/references/extensions/contribution-api/#native-view-toolbar-actions) | [Native actions](native-actions.md) |
| Middleware, hooks, events, and schedules | [Middlewares and hooks](https://prompt.studio/docs/references/extensions/command-and-process-api/#middlewares-and-hooks), [Lifecycle automation](https://prompt.studio/docs/references/extensions/lifecycle-automation/), [Automation cookbook](https://prompt.studio/docs/guides/extensions/automation/) | |
| Long-running work | [Durable work](https://prompt.studio/docs/references/extensions/durable-automation/) | |
| Structured data | [Save related records](https://prompt.studio/docs/guides/sdk/storage/), [Grouped storage](https://prompt.studio/docs/references/sdk/storage/), [Data migrations](https://prompt.studio/docs/references/extensions/data-migrations/) | [Storage and workspaces](host-storage-and-workspaces.md) |
| Extension-owned files | [Extension file storage](https://prompt.studio/docs/guides/extensions/extension-storage/), [Artifact mounts and storage](https://prompt.studio/docs/references/extensions/webview-and-storage-api/#artifact-mounts-and-storage) | [Storage and workspaces](host-storage-and-workspaces.md) |
| Tables, boards, trees, controls, and files | [Dashboard UI contributions](https://prompt.studio/docs/references/extensions/contribution-api/#dashboard-ui-contributions), [Views: filter, sort, and display](https://prompt.studio/docs/references/extensions/contribution-api/#views-filter-sort-and-display) | This page |
| Collection badges that open pages or panels | [Collection badge navigation](https://prompt.studio/docs/references/extensions/contribution-api/#dashboard-ui-contributions) | [Navigation and removal](#navigation-and-removal) |
| Refresh after a change | [Renderer edit and refresh](https://prompt.studio/docs/references/extensions/renderer-edit-refresh-lifecycle/) | This page |
| Pages, panels, and navigation | [Workbench composition](https://prompt.studio/docs/references/extensions/contextual-workbench-composition/), [Navigation and layout state](https://prompt.studio/docs/references/extensions/navigation-and-layout-state/), [Sidenav levels](https://prompt.studio/docs/references/extensions/contribution-api/#sidenav-levels), [Workbench cookbook](https://prompt.studio/docs/guides/extensions/workbench-cookbook/) | [Pages and panels](pages.md) |
| Modes and chrome | [Modes and layout](https://prompt.studio/docs/references/extensions/modes-and-layout/) | [Pages and panels](pages.md) |
| Custom UI in a webview | [Webview client](https://prompt.studio/docs/references/extensions/webview-and-storage-api/#webview-client), [Package assets](https://prompt.studio/docs/references/extensions/webview-and-storage-api/#package-assets) | [Webviews](webviews.md) |
| Extension settings | [Settings](https://prompt.studio/docs/references/extensions/contribution-api/#settings) | |
| Workflow states on a board | [Workflow status migration](https://prompt.studio/docs/references/extensions/workflow-status-migration/) | |
| Agent harnesses | [Harness command API](https://prompt.studio/docs/references/extensions/harness-commands/), [Agents and harnesses](https://prompt.studio/docs/guides/concepts/agents/) | |
| SDK methods | [Method reference](https://prompt.studio/docs/references/sdk/api/) | |
| Validate | [Smoke checks](https://prompt.studio/docs/guides/extensions/smoke-checks/) | [Validation](validation.md) |

## Offline essentials

### Package and entry

- `package.json` needs `name`, `version`, `publisher`, `main`, `type: "module"`, and `engines.pstdio`. The extension ID is `<publisher>.<name>`. Use lowercase kebab-case for `name`.
- `extension.ts` has one default export: `defineExtension({ ... })`. Do not put `id`, `name`, `version`, or other identity fields in it.
- Local contribution IDs are lowercase kebab-case segments joined by dots, such as `ticket-status.create`. In package `bookmarks`, command `add` becomes `pst bookmarks add`, and command `ticket-status.create` becomes `pst bookmarks ticket-status create`.
- Use `packageAsset("./path", import.meta.url)` for every shipped file. The path must stay inside the package.

### Commands are the single entry point

A command with `cli: true` is also a CLI command. View controls, row actions, and the palette call the same command. Return JSON data. A person and an agent then use one code path. Check both entry points: run `pst <name> <command> --help`, call the command from the CLI, and use the same action in the dashboard.

### Storage results and writes

The [examples](examples.md) that persist records use extension API 0.7. Check the installed SDK and host before copying them.

- Declare `storage.kinds` in the extension and give each edit a kind and ID. Use `ctx.storage.records.ids.create()` for a new ID.
- Read one record with `records.get(id)`. For lists, pass `kind` and `limit` to `records.query`, then use `next` as the following page’s `after`.
- Save related edits together using `records.commit({ operationId, edits })`. Retry an uncertain operation with the same ID. Check for `state === "refused"` before emitting an event.
- For a conditional edit, pass `observed: row.at` and `conditional: true`. For a local creation that requires an unused ID, pass `localGuards: [{ id, at: null }]`.
- Declare collaborative text by field path, for example `storage: { kinds: { note: { text: ["/body"] } } }`. Keep file references and structured data small. See [Keep records small](host-storage-and-workspaces.md#keep-records-small).

For the earlier collection API through 0.6, use these rules when maintaining an existing extension.

- `list()` returns a plain array of items: `TItem[]`. It is not `{ items }` or `{ rows }`. Map it to rows yourself in a table `query`.
- `get(id)` returns the item or `undefined`.
- `put(id, value)` creates or replaces. Use it for new items.
- `update(id, value)` replaces only an existing item. It throws if the item was deleted, so a late edit cannot bring a deleted item back. Use it for edits. Do not check `get` and then call `put`; another writer can delete the item between the two calls.
- For mounted text files, `writeText` creates or replaces and `updateText` changes only an existing file.

- Keep records small. On APIs 0.3 through 0.6 the host refuses a record over 256 KiB and a commit over 4 MiB of JSON. Store file bodies, images, and other large content as files. See [Keep records small](host-storage-and-workspaces.md#keep-records-small).

On APIs 0.2 through 0.6, prefer `ctx.storage.records`. Read a record, keep its revision, and commit related changes as one group. Read the [save workflow](https://prompt.studio/docs/guides/sdk/storage/) before you use it.

### Save first, then emit the event

1. Validate the input.
2. Write to storage and wait for the write to finish.
3. Emit the change event with `ctx.events.emit(eventRef, payload)`.
4. Return the saved value.

Never emit before the write succeeds. A failed write must not emit. Views that list the event in `refreshEvents` run their `query` again; webviews subscribe and read again. The event payload is a signal, not the data.

### Table and board actions receive IDs, activation receives the row

| Callback | What the host passes |
| --- | --- |
| `rowActions` command (data table and kanban) | Command input `{ rowId }`: the row's `id` string |
| `selectionActions` command (data table, with `selectionMode: "multiple"`) | Command input `{ rowIds }`: an array of row `id` strings |
| `onRowActivate(ctx, { row })` | The whole row object: `{ id, values, resource? }` for a table |

Declare `rowId: params.text({ required: true })` or `rowIds: params.json<string[]>()` on the action's command, and load the item by that ID. Do not expect `row` or `values` in an action command. A data table runs the action command at once. On a kanban board, an action command that declares parameters first opens its form, with `rowId` filled in. Row activation only requests navigation with `ctx.navigation.open(target)` and returns nothing.

### Navigation and removal

- Commands and callbacks request navigation with `ctx.navigation.open(target)`. A returned target is only data and does nothing.
- After deleting a resource, call `await ctx.resources.removed({ type, id })` so open views close their bindings.
- The host never guesses a page from a resource kind. Give every target an explicit page or panel.
- From API 0.3.0 (planned for Prompt Studio 0.46), `CollectionBadgeItem.action` accepts any navigation target, including a page-owned panel beside the collection. It runs without activating the card and takes precedence over the deprecated page-only `target`. Older hosts support only `target`. Publish the SDK and host before adopting `action`.

### Each project has its own data

`ctx.storage` belongs to the extension in the current project. Another project that enables the same extension sees different data. A unit test with the SDK's memory storage cannot show this. To check it, link two real project folders, enable the extension in both, add an item in one, and list in both:

```sh
pst <name> list --project-id <first-project-id> --json
pst <name> list --project-id <second-project-id> --json
```

On API 0.7, pass a group to `ctx.storage.files.put(input, scope)` and `ctx.storage.files.list(scope)` for resource-owned files. Earlier versions use `ctx.storage.scope(...)`.

### Board lanes

For a compact row, use `boardLanes` with a qualified view target and a dedicated `readOnly: true` query command. Use a separate read-only command for optional disclosure. Neither handler may mutate data, stream, request confirmation, copy to the clipboard or expose CLI, menu, palette or automation entry points. Honor the supplied column keys, page size and cursor. For a row lookup, return only the eligible requested row or an empty page, with `nextCursor: null`. The user enables **Extension lane** per view.
