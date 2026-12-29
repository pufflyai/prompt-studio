# Navigation and layout state

The page location says where the user is. The layout says which panels are open. This page explains both and how navigation changes them.

A page location owns the page reference, optional resource, document section, selected `tab`, typed page params, and contextual parent. Browser URLs, Back/Forward, breadcrumbs, and saved navigation use that location. `ResourceRef` uses `type`, `id`, and optional label and ownership fields. URI conversion belongs to the host's routing and persistence adapters.

A saved location keeps the resource as it was when the page opened, and a URL carries resource identity, declared document selection, and page params. A resource kind can name a `resolve` command so the open page follows its data. The host runs that command with `ctx.resource` set to the open resource when another resource opens and after the owning extension emits an event. The command returns the current reference, or `null`. The host takes its label, icon, shorthand, and metadata, and keeps the open resource's identity and route. Menus that match `when.metadata` then read current values. Return page state that arrived in `ctx.resource`, such as a selected document, with the result. Only the kind's own extension can provide the command.

A page declares its routed resource constraint with `resource: { kinds }` and shows one `view`. When that view has [`Tabs`](0036-composed-views.md#tabs), the location keeps the selected section, and a page target can name it with `tab`. A link to a section that does not exist opens the first one.

Mode placements hold a static view or a resource binding. Static presence is open or closed; the deprecated fixed value behaves like open in tab regions. A binding has kinds, view, and optional add navigation. It opens each resource in its own tab.

Workspace Changes and Files use static slots that can close and reopen. They receive the page's workspace resource and remain available while switching workspaces.

A dialog target (`{ kind: "dialog", page, resource?, params? }`) presents a page in the host modal layer. The page reference, resource constraint, and declared params are validated just as for page navigation. Panel menus are not rendered in dialogs. Its renderer receives its own resource and params; Main, the route, and browser history stay in place. Escape, the close button, or a declared `placement.close` webview capability dismisses the form. Switching projects or removing the page closes it. Dialog targets cannot appear in compound navigation. Webviews receive `presentation: "dialog"`; `client.page` reads and updates that form's params without changing Main. A native number control can declare `enabledBy` with a boolean control ID; its count remains visible and disabled until that toggle is on.

A page target normally changes location and selects its mode. Page and panel targets can specify `region: "main" | "side" | "secondary"`. An auxiliary page target requires a resource and opens its semantic view without replacing Main; a cross-mode target first enters its owning mode. Resource links default to an unpinned Side preview. Normal navigation, creation and explicit drops keep their requested destination. A panel target preserves location and requires an active owner. A compound target prepares its page and panel steps against proposed state, then commits once. A failed preparation changes no history, breadcrumbs, page instances, shared placements, selection, or region visibility. Commands and external links are standalone actions.

The breadcrumb label of a resource follows the page's `tab` presentation, including updates
after renaming. Every resource crumb resolves its own resource-owned actions. The current view's crumb
also receives that view's custom menu groups; parent crumbs do not inherit them.
The trailing dropdown uses the current placement's resource, or the page resource when
there is no resource placement, and adds current-page actions such as Copy link.
Right-click, the Context Menu key, or Shift+F10 opens its actions.

An explicit target parent supplies contextual breadcrumbs. Without one, navigation uses the page's declared parent. Closing an auxiliary panel preserves the route. `openOn: "page-resource"` opens a matching binding during page navigation; closing it keeps it closed until another navigation.

The browser owns history. Page location persistence stays at version 1. Layout cache version 5 stores resource identity keys, Main collections, and the Side Panel presentation in the `side` region. Incompatible layout cache entries are discarded, including their Side Panel presentation, while valid locations, resource data, tree state, and menu preferences remain intact. Collection state uses the existing location key to separate workspaces.

Opening or selecting a tab in Side or Secondary keeps the current history entry and preserves Forward navigation. Back and Forward within one mode close the tabs that the outgoing page opened automatically in Side and Bottom, and keep every tab that a person opened there.

Main always shows one page location. Opening another page replaces it and adds a history entry.

The project/mode layout cache owns all Side/Bottom tabs, visibility and sizes, including tabs created by a page. The tab's actual panel determines its lifetime; its creator does not. Switching modes preserves all outgoing tabs, including previews, and restores the destination mode as left. Modes with no panels hide every tray without deleting another mode’s saved layout.

Layout snapshots store placement data. Runtime tab providers, including labels, menus and subscriptions, come from the current registered contribution when a snapshot restores. They are never read as executable providers from JSON.

Resource-page panel choices use the resource and its declared document as their owner. Section, source-position and parent breadcrumb changes keep those same choices.

Moving the page on screen to Side or Bottom makes it a tab there. That tab stays across other pages in the same mode, including after reload. Main then shows the default page. For example, moving Tickets to Side keeps Tickets visible while a ticket opens in Main. Moving a Zipline issue from Side to Bottom keeps it in Bottom while visiting the board. Closing, pinning or unpinning such a tab edits its current panel and preserves the current route. Dropping it on Main opens its page. A page view has an identity for each resource, so opening resource B cannot replace resource A that was moved into another panel.

See the [cookbook](../../guides/extensions/0002-workbench-cookbook.md) for working examples. Host app authors can read the [workbench reference](../workbench/0001-overview.md) for the host controllers.

Params describe view state and stay out of layout cache and breadcrumb identity. A page target carries all destination overrides and pushes history when they change. The page owner can use `page.params.update` to patch params and replace the current history entry. Defaults are omitted from URLs. Invalid URL values use defaults; invalid navigation values fail before any state changes. See [Page params](0005-webview-and-storage-api.md#page-params).

Resource-list enum options can declare `contextMenuActions` with an `id`, localized `label`, `action` navigation target and optional `disabled` state. These actions belong to the group header and retain the declaring extension and project when invoked. Page dialogs use the standard dialog header and content sizing; embedded webviews report their content height. Workspace creation pages belong to their provider; use the reference exported by that tool.

Resource references can supply `iconColor` and `iconLabel` with `icon`. Workbench
uses that presentation in resource breadcrumbs, tabs, tree rows, and resource
search. The color is a semantic theme token and the label describes the state for
assistive technology.

An extension can declare `resourcePresentations` entries naming a `resourceKind`,
its own `resolve` command, and `refreshEvents`. This lets an installed tool provide
presentation for a host resource kind such as sessions. Each kind accepts one
enabled provider. Conflicting providers produce a contribution diagnostic. The
resolve command receives `ctx.resource` and returns its current reference. The
host preserves resource identity and refreshes open resources after the declared
events. The owning extension computes the presentation from its current data.

*Updated at: 2026-12-28*
