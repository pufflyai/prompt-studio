# Contributions

Contributions are what an extension adds to Prompt Studio. This page lists every contribution kind and covers views, settings, keybindings, and themes.

These topics have their own pages:

| Page | Topics |
| --- | --- |
| [Agent sessions](0035-sessions.md) | Creating, following, queueing and searching sessions |
| [Composed views](0036-composed-views.md) | Built-in components, buttons, panels, live content, webviews |
| [Tables and boards](0037-tables-and-boards.md) | Filters, row actions, charts, saved views, paging |
| [Sidenav, status bar, and action bars](0038-navigation-and-bars.md) | Sidebar, status bar widgets, tool rails |
| [Project setup and dashboard commands](0039-project-setup.md) | Default pages, setup screens, dashboard commands |

## Contribution Surfaces

| Surface                                           | Product role                                                                                      |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `commands`                                        | User-triggered, CLI-triggered, scheduled, or automation-triggered operations.                     |
| `keybindings`                                     | Global app-level shortcuts that run a navigation action, using TanStack Hotkeys syntax.           |
| `middlewares`                                     | Pre-command checks that may continue, patch params, replace invocation data, or reject.           |
| `hooks`                                           | Event observers that run after a product event is emitted.                                        |
| `schedules`                                       | Cron-driven command invocation.                                                                   |
| `views`                                           | Composed views from built-in components, and webviews.                                  |
| `pages`                                           | Routed screens that show one view, with optional resource constraints.                                              |
| `placements`                                      | Mode-wide static views or resource bindings.                                                        |
| `navigationItems`, `navigationTrees`              | Explicit actions and Sidenav trees owned by a mode or page.                                        |
| `resourceKinds`                                   | Domain resource identity, labels, icons, hierarchy and [actions](0036-composed-views.md#actions-on-a-resource).                                     |
| `resourceHierarchyProviders`                      | Domain parent lookup for resources. Page targets supply breadcrumb destinations.                                   |
| `statusBarItems`                                  | Views in the host status bar with device-local user order and alignment.                 |
| `statuses`                                        | Deprecated workflow providers; use query-owned enums and an extension settings panel.                     |
| `settings`, `settingsSections` | Extension setting definitions and grouped settings sections. |
| `templateTypes` | Commands and metadata for extension-owned template editing. |
| `commandPaletteResources` | Searchable resources with explicit activation targets and optional accessible status `indicator` (`icon`, `color`, `label`). Declare `resourceKind` to supply matching resource-parameter pickers. |
| `translations`, `defaultLocale` | Localized contribution labels and the fallback locale. |
| `settingsPanels`                                  | References that place views in host-owned settings slots.                                          |
| `modes`                                           | Typed Workbench mode contributions.                                                                |
| `activityItems`                                   | Activity-rail entries that select a Workbench mode.                                                |
| `templates`, `skills`, `themes`, `fileIconThemes` | Packaged catalog assets.                                                                          |
| `artifactMounts`                                  | Safe repo-local file access under `.pstdio/extension-storage/<publisher>.<name>/`. `watch: true` adds change events. |
| `workspaceTypes`, `harnesses`                     | Provider integrations owned by the extension runtime.                                             |
| `connections`                                     | Host-managed HTTP access to a declared remote control plane.                                       |

UI contributions attach to targets that the host owns. [Workbench composition](0008-contextual-workbench-composition.md) explains how views, pages, modes, and panels fit together.

[Native chat](0028-native-chat.md) provides immediate composers and canonical
conversations with scoped callbacks to the existing session services.

## Authoring Boundaries

Extensions declare metadata and handlers; the host owns installation, project enablement, command routing, workbench chrome, trusted context keys, and layout primitives.

## Dashboard UI Contributions

Native controls views can declare a harness field with `{ id: "agent", name: "Model", type: "harness", defaultValue: { harnessId, model, params } }`. Its value is the same object accepted by `ctx.sessions.create({ harness: value })`. The host renders its harness, model and model options inline using the command-form picker. Use `onApply` to save the choice or `onValueChange` to save each edit. This control requires API 0.1.3.

Controls with `onApply` keep edited values during background refreshes. Apply saves the draft; a rejected save shows its error beside the unchanged inputs. Reset discards the draft and uses the latest saved values. An optional `onReset` also lets the extension reset its stored values. Each resource owns a separate draft.

Dashboard UI contributions have one ownership model:

- a view owns its body, which is `composed` from built-in components or a `webview`
- a page owns a route, mode, optional resource constraint, and the view that Main shows
- `Tabs` inside a composed view holds the fixed sections of a page
- a placement owns a shared mode panel with a static-view or resource-binding item
- a navigation item uses a typed action instead of encoded route or command fields
- a navigation tree adds a tree view to a mode or page in the shared Sidenav
- a `Panel` inside a composed view holds more components, or includes another view
- status-bar and settings contributions reference views; they do not duplicate view bodies

Local ids are explicit. The runtime normalizes them as
`${extensionId}.${contributionKind}.${localId}`. Use the `ref` returned by each `define*`
helper instead of rebuilding that id. Resources still identify domain objects such as
tickets, workspaces, and sessions. Paths belong to pages, never views.

```tsx
import { defineExtension, defineNavigationTree, defineView, workbenchModes } from "@pstdio/sdk/extensions";
import { Tree } from "@pstdio/sdk/extensions/components";

const files = defineView({
  id: "files",
  title: "Files",
  body: {
    kind: "composed",
    render: () => (
      <Tree
        structure={[{ id: "files", label: "Files" }]}
        body={async () => [{ id: "files", label: "Files", nodes: [] }]}
      />
    ),
  },
});

export default defineExtension({
  views: [files],
  navigationTrees: [
    defineNavigationTree({
      id: "project-files",
      owner: workbenchModes.project,
      slot: "content",
      view: files.ref,
      resourceScope: "project",
    }),
  ],
});
```

`body` and optional `footer` return `TreeViewSection[]`. Optional `loadChildren` returns `TreeNode[]` for lazy child
content. Renderer callbacks receive the active project, resource, renderer id, tree state, filter text, and selected
node context.

For long collections, set `nextCursor` on a section or on a node with its first `children` page, and provide
`page(ctx, input)`. It receives the cursor, the same renderer/filter scope, and either
`parent: { kind: "section", id }` or `parent: { kind: "node", node }`. Return `{ nodes, nextCursor? }`.
The host appends these nodes as siblings when the collection's end enters the viewport. Omit the cursor when
exhausted. Keep node IDs stable across pages, including date headings. Collapsed collections do not load pages.
The host preserves existing rows and focus, prevents concurrent duplicate reads, cancels pages after query/resource
changes or refresh, and shows failures with inline Retry. Do not add a synthetic “More” node or a pagination button.
This needs extension API 0.4.0 or later and the host capability `view.tree.pages.v1`.

Optional `structure` declares body section IDs, labels, and collapse and visibility settings in view metadata. The host renders this layout synchronously, then starts content reads after that render commits. Pending sections show a spinner rather than an empty result. The callback's final sections replace the structure, including sections that turn out to be empty or absent. Use the same IDs in both declarations so expansion and customization stay attached to the section. A structure section can include `resourceNode: { id, icon }` to show the bound resource using its already-known label without a callback.

Navigation trees default to `resourceScope: "selection"`, so selecting a different resource starts a new read. Use `resourceScope: "project"` when the tree reads project data independently of the selected resource, such as a shared notes list. Its callbacks receive the project and no resource; selection changes keep its rows visible. Declared refresh events still update its data. The owner still controls where the tree appears.

Kanban query rows can include a page `target`. Clicking such a row opens that target immediately, without an activation callback. Include any conditional destination in the query result, using the data already loaded for that row. A target takes precedence over `onRowActivate`; rows without a target retain their callback behavior. Targets and their resources are scoped to the contributing extension and project.

Set `selected: true` on the current node when several rows share a resource, such as
documents within one ticket. The declaration stays on the node when trees are combined
and their IDs are scoped. While its resource or page is active, it takes precedence
over saved row selection and automatic page or resource matching. A contextual parent
tree's declared document selection does not override the open workspace.
Rows without a resource or a page or panel target, such as rows that run a command, keep their declared selection.

Set `tooltip` to show text while the pointer rests on a row or the row has keyboard focus, such as the full path of a file whose row shows only its name. `iconTooltip` shows text only over the row icon. Use one of the two on a row, not both.

Set `badge: { label: "3", color: "orange" }` for a trailing count beside a tree row. It uses the notification count badge style. Omit it when there is no count to show.

Set `tags` to show display-only labels after a tree row's label, such as a region or a draft state. Each tag has an `id`, a `label` and optional `icon`, `color` and `tooltip`, the same shape as kanban `badge-list` items without an action. Two tags show; the rest collapse into a "+N" chip whose tooltip lists them, and screen readers read every tag. Long tags truncate at a fixed width, and the count `badge` stays last. Clicking a tag activates the row. Tags need API 0.5.0 or later.

Kanban attributes with `display: { kind: "badge-list", itemsAttributeId: "items" }` read their badges from the named row attribute. Each item has an `id`, `label`, and optional `icon`, `color`, `tooltip`, and `action`. The action accepts any navigation target, including a page-owned panel that opens beside the collection without changing its route. Page, panel, and resource references are scoped to the contributing extension and project. Actions run without activating the card. The older page-only `target` remains supported and is deprecated in favor of `action`; when both are present, `action` wins. Badge actions need API 0.3.0 or later.

Tree rows use `resource` as their action subject and `target` as their normal-click destination. Right-clicking
a row resolves the registered actions for its resource kind and adds its `contextMenuActions`. The command and
any parameter dialog keep the clicked resource as their context, even when another resource is open.

The host refreshes the tree after a section or row action runs. An action command calls
`ctx.navigation.open(target)` to move the page, for example back to the ticket body after deleting an open
document. The host applies explicit requests once after a successful command. Returned values remain data.

Set `resource` explicitly on ticket, workspace, and other resource rows. Reuse the same reference in `target`
when the destination represents that resource. A ticket file can instead open its parent ticket page and use
row actions with explicit ticket and file IDs. It must not use the parent ticket as its action subject.

Resource menus work in the Sidenav and standalone trees. A row menu takes precedence over Sidenav customization.
Right-clicking the background or a plain navigation row still opens the customization menu. Workspace rows use
current host capability data, including default-workspace restrictions, when resolving their actions.

The owner can be a mode or page ref. A mode-owned tree adds sections to that mode's navigation. A page-owned
`content` tree starts a [Sidenav level](0038-navigation-and-bars.md#sidenav-levels) instead, which is deprecated. The Sidenav renders one tree with pinned
`header` and `footer` slots and one scrolling `content` slot.

From API 0.4.0, a navigation tree can declare `optionalOwner: true` when its page or mode
belongs to another extension. The tree stays inactive while that extension is absent, disabled, or removed,
and attaches through normal registration when the provider returns. This supports independent installation
and default-install ordering. Declare `optionalView: true` separately when the tree view belongs to another
extension: the tree stays inactive while that view provider is absent and attaches when it returns.
Missing local owners and missing pages/modes in a present foreign extension remain validation errors.
Missing local views, missing views in a present provider, and references to non-tree views also remain errors.
Without the corresponding opt-in, missing owners and views retain their existing validation errors.


Workspace resources use the host project mode. Target workspace actions with
`workbenchResourceKinds.workspace`; the SDK does not export a host workspace mode.

The host adds **Copy link** to the breadcrumb menu on every page. It copies the page URL, including the selected
document. Do not add a separate copy-link action or view to an extension.

A resource kind's `resolveMany` command returns current `ResourceResolution` records with owner page targets.
When no single-resource `resolve` command is declared, the dashboard also uses this resolver for the open
resource after navigation and owner events. When the target
matches the open page, resource, and selected document, its parent chain restores the breadcrumb ancestry.
The open page keeps its params, section, and source position. Keep document-selection metadata in the returned
reference. For a file inside another resource, return a file-labeled target with the resource's body target as
its parent. This keeps copied links and renamed files consistent with sidebar navigation.

See [Workbench composition](0008-contextual-workbench-composition.md) and [Modes and layout](0009-modes-and-layout.md) for the full rules.

## Controls layout

A native controls view stacks its fields for reading and filling in. The options in this section need extension API 0.7.0 or later, which is not in a stable release yet.

Add `density: "compact"` to the source for a tool's properties beside a canvas: fields are lower, sliders sit beside their number, and read-only values sit beside their name.

- A harness picker lists available agent profiles under **Presets**. Picking one copies its harness, model and options into the field. Set `profileReferences: true` on a harness control to receive `{ profileId }` instead. Store that reference and resolve it through `profiles.resolve.v1` before starting work. Selecting a model directly or changing an option returns a concrete harness again.
- `rows` on a text field with several lines sets its starting height.
- `hideLabel` on a text field shows the name as the placeholder instead. On an actions field it removes the label.
- `primary` on an action option fills its button. Use it once, for the action people come for.
- A `tokens` field holds a list of short texts and shows each as a bubble. Enter or a comma completes one. With `format: "email"` a space completes one too, and an entry that is not an address is marked. Check the addresses again when you use them.

## Settings

Use the shared settings components for extension preferences (RB 5.A.3). The host renders declared fields and settings views that show `Controls` automatically. In custom webviews, use `SettingsList` from `@pstdio/ui` for groups of fields or compose `SettingsGroup` and `SettingsRow` for custom controls. Spread the row’s control props onto the focusable input so its label and description remain accessible.

`settings.properties` declares values that the host stores for one project or for all projects, as set by `scope`. **Settings → Extensions** shows a field for each `boolean`, `number`, and `string` setting. Array and object settings need the extension's own view, placed with `settingsPanels`.

Use `workbenchSlots.extensionSettings` or `workbenchSlots.projectSettings` for project panels. A single page opens directly. Multiple pages appear under the extension in declaration order. List the properties a panel edits with `settingKeys`, for example `settingKeys: ["board.columns"]`. The host omits those keys from the generated form for this extension. Older hosts ignore this optional field.

A string setting can offer two kinds of choices.

- `enum` lists fixed values. The host refuses any other value.
- `options` loads the choices from a command when the settings page opens. It uses the same `ParamOptionSource` as command params: `command`, `valueField`, `labelField`, and optional `params`. The command returns a list of rows. A `{ kind: "param-value", key }` param passes the current value of another setting.

A setting with `options` shows as a searchable dropdown, with the same loading and error states as command dialogs. Clearing it removes the saved value, so the setting falls back to its `default`. The host does not check saved values against the options, because choices such as remote branches can disappear after a value is saved. The dropdown keeps showing a saved value that the command no longer lists. Check the value where the extension uses it.

```ts
"implementation.defaultTargetBranch": {
  type: "string",
  scope: "project",
  default: "",
  title: "Default target branch",
  options: { command: implementationTargetsCommand.ref, valueField: "branch", labelField: "branch" },
},
```

Only `string` settings accept `options`; on other types the host ignores `options` and reports a warning. The option command must belong to the same extension. A command ref that names no command of the extension is reported as `unknown_setting_option_command`. Setting `options` needs extension API 0.1.2.

## App-wide settings

Use `workbenchSlots.globalSettings` for a global panel in each project where the extension is enabled. Panel placement does not change a setting's storage scope.

```ts
const panel = defineSettingsPanel({
  id: "device",
  view: deviceView.ref,
  slot: workbenchSlots.globalSettings,
});
```

Each property in `settings.properties` declares `scope: "project"`, `"global"`, or
`"device"`. Project values belong to the project extension instance. Global values
belong to the installed extension. Device values belong to the extension identity
on this host, so they are shared across its projects and installed copies, persist
across restarts, and never enter synced project data. Another device starts with
the declared default. A remote host stores values on that host, not in the browser.
Every installed copy with the same extension ID reads the same device values, so
store only values that any copy of the extension may read.

Commands use `ctx.settings.all()`, `get(key)`, `set(key, value)`, and `delete(key)`.
Webviews use the same methods on `client.settings` and declare the matching
`extension.settings.*` capabilities. The host selects storage from the property's
declared scope. Deleting an override restores its default.

Extension code should not:

- define package identity inside `defineExtension()`
- invent dashboard target ids outside the SDK target registry
- import Prompt Studio packages other than `@pstdio/sdk` and `@pstdio/ui`
- write outside package assets, API-owned storage, or declared artifact mounts
- assume a target maps to a fixed physical location across dashboard implementations

When extension UI needs dashboard placement, attach it to a host-owned target and optionally add a `when` expression. The dashboard decides how that target maps to current UI.

## Keybindings

Keybindings bind app-level keyboard shortcuts to a navigation `action`. The action is any navigation target: a command, a page, a panel, an href, or a compound target. Pages and panels bind directly; no wrapper command is needed. Chords use `@tanstack/hotkeys` syntax and are validated by the extension runtime. Invalid chords, modifier-only chords, direct chords whose first step types text (a printable key or Space, alone or with only Shift), and duplicate platform-aware chords are reported by extension checks and dropped from metadata. Single keys belong in a shortcut-mode `layer`.

Help → Keyboard shortcuts lists assigned actions. Change direct shortcuts in Settings → Workbench → Keyboard shortcuts. Menus, the command palette, and navigation items supply readable action labels. Repeated placements of the same target and parameters share one row. Different parameters remain separate. The reference updates when extensions change. Hidden row actions release label space; labels truncate only when visible content needs that space. Navigation rows show effective shortcut hints while keyboard mode is active. Row actions use the existing hover fade and remain visible while keyboard focus is inside the row. Command shortcuts without supplied parameters open the shared parameter form before execution.

Layered bindings add `layer` (`view`, `go`, `create`, `current`, or `settings`; `extensions` and `help` are deprecated and join `current`) and `targetScope` (`project`, `resource`, or `panel`). Their keys are letters or numbers relative to the group. Shared keys open an action or target chooser. Completed actions exit shortcut mode; tab navigation remains active until Enter or Escape. The deprecated `sticky` field is accepted for older declarations but no longer retains mode after completion. Existing direct bindings can declare `allowInInputs`; use it only for explicit workbench chords that must be consumed before editors. It applies only to chords that hold Alt, Ctrl, or Cmd; plain keys always reach the editor. See [Keyboard shortcuts](../workbench/0006-keyboard.md) for navigation, target rules, preferences, and nested webviews.

Press Alt+Shift+Space to enter shortcut mode. Enabled extensions contribute destinations under Go (G) and creation actions under Create (C). For example, G then N opens Notes and C then N creates a note. Planner uses C then T for a ticket and Pages uses C then A for an artifact. Alt+Shift+S toggles the navigation panel, Alt+Shift+O opens Extensions, Mod+Alt+S starts a new session and Mod+, opens Settings. See the [extension shortcut reference](../workbench/0007-extension-shortcuts.md) for shared keys and destinations.

Prefer `Mod+...` so the chord maps to `Cmd` on macOS and `Ctrl` on Windows/Linux without an override. Avoid chords already claimed by browsers, OSes, or developer tooling (`Mod+T`, `Mod+W`, `Mod+R`, `Mod+P`, `Mod+S`, `Mod+Shift+P`, `Mod+Shift+I`, `F5`, `F11`, `F12`, …); the extension runtime emits a `reserved_keybinding_chord` warning when a contribution hits a reserved chord on any platform. Reach for multi-step chords like `mod+k mod+t` if no single chord is safe.

```ts
import { defineCommand, defineExtension, defineKeybinding } from "@pstdio/sdk/extensions";

const preview = defineCommand({
  id: "preview",
  title: "Preview",
  async run(_ctx, _commandParams) {
    return { opened: true };
  },
});

export default defineExtension({
  commands: [preview],
  keybindings: [
    defineKeybinding({
      id: "preview",
      key: "mod+shift+y",
      mac: "cmd+shift+y",
      win: "ctrl+shift+y",
      linux: "ctrl+shift+y",
      action: { kind: "command", target: { command: preview.ref } },
      when: { resourceType: [{ extensionId: "pstdio.marp", kind: "resource-kind", id: "presentation" }] },
    }),
  ],
});
```

A command action may pass params with `target: { command: preview.ref, params: { ... } }`. Use `action: { kind: "page", page: somePage.ref }` or `action: { kind: "panel", panel: somePage.panels.someSlot }` to open a page or panel directly.

## Appearance Contributions

Themes and file icon themes use contribution arrays. Define each theme with a
local ID and register the returned definition. Use its typed ref for a mode's
`defaultTheme`.

```ts
import { defineExtension, defineTheme, packageAsset } from "@pstdio/sdk/extensions";

const monokai = defineTheme({
  id: "monokai",
  title: "Monokai",
  format: "vscode-color-theme",
  mode: "dark",
  source: packageAsset("./themes/monokai.json", import.meta.url),
});

export default defineExtension({ themes: [monokai] });
```

The runtime qualifies the ref with the extension owner. For publisher `acme` and
package `planner`, the theme ID is `acme.planner.theme.monokai`.

The runtime and public UI importer share one pure theme converter.
It supplies application roles from VS Code colors, then applies `pstdio.colors`
overrides. Editor colors and syntax rules go to Monaco separately.

Normal control selection uses a tint of the app foreground over its background.
`editor.selectionBackground` remains an editor text-selection color; it does not
set pressed buttons or selected navigation rows. Primary buttons derive missing
hover and pressed colors from their own palette, with readable text in each state.

Subtle surfaces, such as user messages, prefer `sideBar.background`. If it is absent
or blends into the canvas, the converter derives a visible surface. Transparent
colors are compared after compositing. Hover fallbacks account for both canvas
and panel backgrounds. Explicit application overrides remain authoritative.

Mapping precedence is explicit: app text prefers `foreground` over
`editor.foreground`; panels prefer `editorWidget.background`, then
`panel.background`, then `sideBar.background`. Menu state colors prefer their
`menu.*` pair over the corresponding `list.*` pair. Input and badge foregrounds
do not replace global text roles. `text.selection` supplies readable app text
selection over `bg.accent-secondary.blue-medium`. `textLink.foreground` sets
`fg.link`, the color of links in document text.

Theme assets support hexadecimal colors (including alpha), inline `tokenColors`,
scope arrays and comma-separated scopes. Set the contribution's `mode` explicitly
when possible; otherwise the asset's `type` and background luminance determine it.
External `include` files and file-based TextMate syntax definitions are unsupported.
Inline their content before importing. Invalid or unsupported assets produce a
diagnostic and are omitted without preventing healthy themes from registering.
Semantic token rules are not imported. Validate text contrast, interactive states,
transparent and identical surfaces, portals, terminal colors, and theme changes
while project contributions load or are removed.

*Updated at: 2026-12-28*
