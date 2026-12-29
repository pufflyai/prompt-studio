# Modes and layout

A mode is a workbench context with its own docked regions, chrome, and theme. This page covers modes, mode placements, chrome, and region settings.

A page declares its base mode, so opening a page always selects the correct mode.

Use `definePlacement` only for content that should remain across pages in that mode:

```ts
definePlacement({
  id: "sessions",
  mode: workbenchModes.project,
  item: { kind: "view", view: sessions.ref, presence: "open" },
  region: "side",
});
```

A placement can show a static view or bind a resource kind to a view. A static item declares `presence`: `open` (open until the user closes it) or `closed` (opened from the Add panel). The deprecated `fixed` value behaves like `open` in tab regions. Every tab can close. Chrome regions have no tabs and stay shown with their owner. A binding opens each resource in its own tab. The tab is a preview until a person pins it, and the next preview replaces it. A binding can declare an `add` action for the Add panel. For content that follows the selection on a page, such as an inspector, put a [`Panel`](0036-composed-views.md#panels) in the page's view instead. A placement may also declare `order` and `addableIn`. The latter chooses the panels whose Add menu and default placeholder offer the tool. Region size and collapsibility belong to the mode's `regionSettings`, not to placements. Region choices are `main`, `secondary`, and `side`; navigation normally belongs in the shared Sidenav tree.

Use `definePage` for content with its own address:

```ts
definePage({
  id: "board",
  title: "Board",
  path: "board",
  mode: workbenchModes.project,
  view: boardView.ref,
});
```

| Field | Use |
| --- | --- |
| `view` | The content of the page. Put its [sections, panels and buttons](0036-composed-views.md) in this view. |
| `resource`, `parent` | The kinds of resource the page can show, and the page above it. A page with a `resource` needs a `parent`. |
| `params` | Values that the page keeps in its URL. A param cannot be named `tab`, because the URL keeps the selected `<Tab>` there. |
| `document` | The metadata key that names the open document |
| `tab` | A label and icon that follow your data, such as the title of a session |
| `panelView` | The [panel](#panel-views) that shows the same content beside other pages. A page with a `resource` finds it without this field. |
| `reuseViewForResources` | Keeps the view open and passes it the next resource, instead of loading it again for each one |

Do not model a page as a mode placement, and do not switch a mode as a separate navigation step. A page target activates the page and its declared mode as one transaction.

Content beside a page has one of two owners. A `Panel` in the page's view opens and closes with that page. A placement belongs to the mode, so it stays while people move between pages of that mode and hides when they switch modes. User open state is stored against the complete owner identity and cannot leak into another page or mode.

## Themes and custom chrome

Set `canFullscreen: false` on a mode to disable Main fullscreen. The host hides its fullscreen control and rejects the matching command and controller entry. Modes allow fullscreen by default. This policy is independent of tab presentation and custom chrome.

Set `singleHeader: true` on a mode whose pages show one view. The header that names the page then lists the view's actions in its menu and shows its panel switches as icons, so the page needs no row for them. A view that places `Views` or `Filters` in its own row keeps its actions in that row. On the web, every mode shows the project and the page's location as one breadcrumb in the app header.

A mode may declare `defaultTheme: theme.ref`. References are qualified with the extension owner during normalization. The workbench applies the theme when entering the mode unless the user has saved another theme for that mode. The default does not replace the global preference. Leaving restores the global preference; returning restores the mode preference.

```ts
const mode = defineMode({
  id: "notes",
  label: "Notes",
  regions: ["main"],
  defaultTheme: paperTheme.ref,
  chrome: { sidenav: pagesView.ref, activity: false, status: syncView.ref },
  regionSettings: {
    sidenav: { size: { defaultPx: 240, minPx: 200, maxPx: 320 }, collapsible: false },
  },
});
```

`chrome` replaces the content of `nav`, `sidenav`, `activity`, or `status` with a declared view while the mode is active. Global panel controls live in host chrome: the web navigation header or the desktop title bar. They remain available beside custom navigation content. Use `false` to hide a chrome region. Omit a key to retain its normal host content. These views share the normal webview capability boundary and receive the active `pageLocation` in their props. Include navigation back to the project when replacing host navigation.

`regionSettings.sidenav` controls a custom sidebar even without a placement. Put page content in the page's `view`. Region settings inherit the host defaults per property.

During a tab drag, only the hovered valid panel shows a faint overlay across its whole container without shifting its content. The overlay covers padding and header controls in attached and floating panels. Tab insertion keeps the shared Sidenav placement indicator.

Main shows one page with its history and breadcrumbs. Opening another page replaces it. For sections inside one page, use [`<Tabs>`](0036-composed-views.md#tabs).

## User arrangement

A declared region is the starting position of a placement. Users can move its tab between Side and Secondary with drag and drop or the tab context menu. A tool's Add choices do not restrict its open tab. Navigation chrome and the Sidenav do not become tabs.

Main holds pages, not placements. Dropping a tab from Side or Secondary on Main opens the page of that tab, when it has one. The page on screen can move to Side or Secondary with **Move to Side** and **Move to Bottom** in its menu, or by dragging the page header. It becomes a tab there.

The + control follows the scrolling tab group. Its choices create or reopen tools allowed in that destination. An open singleton is omitted from every panel's choices. Resource bindings appear only when they declare an explicit `add` action; the current page resource never creates an individual-resource choice. Open existing resources through navigation or resource search.

An empty Side or Bottom panel without a custom placeholder shows a card grid without a heading of the same available tabs as **Add panel**. The grid uses two columns in a wide panel and one in a narrow panel. Cards share hover, pressed, and keyboard focus states. Choosing a card uses the same opening action and permissions. Placements can declare `addableIn` to restrict only the panels whose Add menu and default placeholder offer them. Tab movement, explicit navigation, and restored positions stay independent. The deprecated `movableTo` field is accepted as an alias for `addableIn` when the latter is omitted; it never restricts movement.

Default tab cards wait until a declared mode has been selected, so startup never presents unrelated tools before the page resolves.

Tool cards use the compact action-card style: small body padding, the standard row label, and a 14 px icon, matching the density of Home's Recent rows. Hover entry and exit are immediate. The chooser is top-aligned with `xl` panel padding, centered horizontally, and capped at the `lg` size token. Narrow panels use the available width and collapse to one column.

Set `reuseViewForResources: true` on a page to keep its view mounted while navigation changes the resource. The view receives the updated resource and owns the state of its content.

Home uses a tabless Main view. Sessions also uses a tabless Main view. Its root opens the new-session composer, whose tab presentation supplies the current breadcrumb label. A resource or draft replaces Main content. Its independent Session panel view offers new drafts and can switch its own resource. Creating from a routed Main draft opens `workbenchPages.session`; creating in a panel replaces that actual viewer. Late completion cannot reopen a source that has closed, switched, or left its project. Tickets uses a tabless board with an independent browser panel view. The ticket editor includes a Properties panel in the page content. Notes tree, search, creation and path links target the Note page; its independent viewer retains the old note-slot reference as a replacement. UI Canvas resource pages use page presentation and keep one live Main viewer across designs. Explicit panel opens use Canvas’s independent resource binding. The Workspaces list and project Files page are tabless. Diff-capable workspace details use Files and Changes tabs in Main; Changes is not a shared file-view menu. Timeline is tabless without a panel view. Pages uses a tabless library and dedicated pages for published artifacts.

Opening a resource activates its page and shows it in Main.

Right-click, Shift+F10, the Context Menu key, and touch long-press open the same grouped tab menu. Normal clicks select. In Side and Secondary, preview and pinned tabs can appear in any order, and Pin and Unpin change retention without changing position. Alt+Left and Alt+Right reorder the focused tab.

A resource tab's menu begins with the resource's actions, then the view's own actions, all without a heading. **Panel** follows with the workbench's Move, Pin and Close. The view itself does not repeat this menu. Only a detached window, or a panel without its header, shows it behind a “…” button. Compose resource operations in the owning view. Place dynamic choices inside `Live` where they can follow the same view to a different placement. A row reuses the actions for its resource. Session switching opens a separate resource search modal.

Placement identity and ownership stay the same when a tab moves. Mode arrangements persist within the project and mode. Reset layout restores the shared mode defaults. It does not delete session or terminal data.

Page content has its own lifetime outside the panel layout. It still participates in resource identity, focus, and view context.

## Panel views

A page can have a panel version, declared with `definePlacement`. A person can then drag its tab onto Main to open the page, and move the page back beside other pages.

When a page has a `resource`, Prompt Studio links it to the only Side or Secondary placement of the extension that shows the same kinds of resource. When several pages could use that panel, it is linked to the page with the same view. Name the panel with `panelView` when the page has no resource, or when several placements or pages fit. A tab whose resource has no page stays in Side or Secondary, because Main always shows a page with its own address.

A static item is a resource browser; a resource binding is a resource viewer. Both use the normal Add menu and card chooser, instance rules, drag behavior, and close/pin actions. The panel can reuse the page's ViewRef or use another renderer. Its lifetime belongs to the mode, so navigating Main does not close it.

```ts
const browser = definePlacement({
  id: "board-browser",
  mode: workbenchModes.project,
  region: "side",
  item: { kind: "view", view: boardView.ref, presence: "closed" },
});
const board = definePage({
  id: "board",
  title: "Board",
  path: "board",
  mode: workbenchModes.project,
  view: boardView.ref,
  panelView: browser.ref,
});
```

Include both declarations in the extension's `pages` and `placements` arrays. An open static browser is a singleton and disappears from Add choices in every panel. A binding needs an explicit `add` action to appear there.

A placement can declare `replaces: [previousPageSlot]` when moving an extension's public page slot to an independent owner. Old links resolve to the new placement. Saved tabs migrate in place, retaining their region, selection, and retention. Each previous slot has one replacement, owned by the same extension. Keep the old public ref exported with `@deprecated` and name the new placement ref.

Static tools support the same Pin tab and Unpin tab actions as resource previews. Static tabs start pinned. Unpinning makes a normal preview that the next one replaces. Retention is stored in the existing layout, independently of the declaration that creates the content.

Resource links open in Main. If the same resource is already open in this project and mode, Workbench selects and reveals its viewer instead. This includes inactive tabs and collapsed panels. A browser's selected row and an automatic `openOn: "page-resource"` context follower do not own independent viewers. Document identity includes the metadata key declared by `page.document`.

A viewer switches its own resource with a caller-relative navigation target:

```ts
await host.navigation.open({
  kind: "viewer",
  operation: "switch",
  from: props.resource,
  resource: nextResource,
});
```

The host captures the calling placement. Extensions cannot choose another viewer's identity. If `from` is no longer displayed there, the request has no effect. Switching to a resource open elsewhere focuses that viewer and leaves the caller unchanged. Use `operation: "replace"` after creating a resource from a draft. It replaces the draft in its actual panel and preserves focus when the draft is inactive. A current Main draft can also provide a compatible `page` ref for the created resource. A resource-free Main landing can omit `from` for a switch or replacement and must provide the destination `page`; its caller must still be the current page content.

Page and viewer targets accept a heading `section` or source `position`. These belong to the selected viewer. Webviews receive them as `props.viewLocation`. Its `pageContext` retains the viewer's page, parent resource hierarchy, and parameters when opened through page navigation. `props.pageLocation` continues to describe Main. Auxiliary switches never rewrite Main's URL, breadcrumbs, or navigation memory.

Closing a selected collection viewer follows the next resource tab. If no routed viewer remains selected, Main returns to the collection's parent location without reopening a closed browser. Creation and switch callbacks stay in their captured project. The host captures the deletion version before an asynchronous command. A later deletion invalidates that older result; a fresh action can still open a recreated resource with the same identity. Native integrations can use `workbench.viewers.capture(identity)` for the same guarded handoff.

Navigation items can use `intent: "restore"` on a page target to return to the last location within that page and ancestor resource context. Restoration does not reserve a resource. If an auxiliary viewer now owns it, Main returns to its landing state and consumes that remembered resource location. Deleting a resource also clears its navigation references. Explicit resource links still focus an existing viewer.

Live views stay mounted during tab selection and page navigation. Iframe state also survives explicit moves in browsers with the DOM `moveBefore` API. See [ADR 0053](../../adrs/0053-temporary-webview-move-fallback.md) for the temporary WebKit limit.

## Panel policy

Each permission is independent. The active mode owns the policy; the saved mode layout owns panel visibility and geometry. Header choices belong to each page layout. Main always remains available as page context. Side and Bottom remain global within the mode.

| Region setting | Behavior |
| --- | --- |
| `canOpen` | Allows revealing a closed panel. Existing open panels remain usable when false. |
| `canClose` | Allows hiding a panel. Closing individual tabs stays independent. A nonclosing surface remains visible after its last tab closes. |
| `acceptsTabs` | Allows new tabs and drops, including moves. Existing tabs remain usable. |
| `movable` | Allows moving the whole panel or action bar. Tab acceptance remains independent. Main and Bottom must both allow movement to flip their order. |
| `resizable` | Allows pointer, keyboard and command resizing. Equal minimum and maximum sizes also prevent resizing. |
| `floatable` | Side only. Allows floating, independently of visibility. Overrides `floatingPanels`. |
| `presentation` | Side only. `"floating"` opens the panel in a window over Main, such as a message over an inbox. Users can dock it, and that choice is kept. Defaults to `"attached"`. |

The booleans are optional and default to true. Unavailable panels reject opening and drops, and stale layouts cannot restore them. Commands validate before publishing navigation. Disallowed controls are omitted. A directional Show or Hide action requires its corresponding permission; a toggle requires both. Tab movement follows the destination panel's availability and `acceptsTabs` policy; Add choices never restrict an existing tab. Side moves left or right of Main. Navigation moves to the far left or right. Main and Bottom can flip their vertical order. The action bar supports all four outer edges. Placement choices persist per project and mode; Reset layout clears them. A mode that disables movement restores that region to its default position.

`floatingPanels` is deprecated in favor of `regionSettings.side.floatable`. Panel `collapsible` is deprecated in favor of `canOpen`/`canClose`; it keeps its legacy drag-collapse behavior, including explicit Show/Hide, when new permissions are omitted. Panel menus still support `collapsible`.

Auxiliary defaults come from mode `regionSettings`. Host and extension pages follow the same rules.

Optional panels still collapse when their final tab closes or moves away. An explicit empty-panel open does not exempt a later final-tab close. Related placement, manual closure and revisit keep the [related-opening rules](0019-related-resource-openings.md). No page Side/Bottom layer or page panel snapshots are added.

Declare `floatingPanels: "hidden"` on the mode to prevent floating side panels. The controller attaches an open floating panel when entering the mode and leaves a closed panel closed. Floating requests and restored state obey the same policy. The default is `"visible"`. Placements do not control floating.

`regionSettings[region].collapsible: false` prevents dragging the region closed. The shared navigation buttons can still hide and reopen it. Hiding preserves its placements. Docked content stays mounted through hide and reopen. It does not close a tab or change the page.

`alwaysShowTabs` is deprecated. Use `showHeader` to show or hide a tab tray. Until its removal, `alwaysShowTabs: false` hides the tab tray when `showHeader` is omitted. Tab support does not affect panel visibility or floating permission.

The host's Project mode and the workbench's [showcase examples](../../../packages/pst-dashboard/src/workbench/canvases/examples/showcases/showcases.canvas.tsx) use these policies:

| Mode | Panel policy |
| --- | --- |
| Project | Session and terminal regions keep single tabs. Side panels may float. |
| Kiln (animation editor) | Floating disabled. Inspector and timeline cannot be dragged closed. Both have navigation visibility buttons. |
| Boombox (music player) | Fixed-height transport cannot be dragged closed. Its navigation visibility button preserves the player. |
| Pigeon, Zipline | Side panels may float, attach, hide, and reopen. Sidebar sizes belong to the mode. |
| Scribble | Custom sidebar keeps its mode size and disables drag collapse. |

Host modes and extension modes use the same settings.

*Updated at: 2026-12-28*
