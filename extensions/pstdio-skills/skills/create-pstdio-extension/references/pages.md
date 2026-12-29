# Pages and panels

A page owns a route and shows one view. The view holds the content, its sections and the panels beside it. A mode owns the panels that stay across pages, region policy, and chrome.

The public contracts are [Composed views](https://prompt.studio/docs/references/extensions/composed-views/), [Modes and layout](https://prompt.studio/docs/references/extensions/modes-and-layout/), [Navigation and layout state](https://prompt.studio/docs/references/extensions/navigation-and-layout-state/), and [Workbench navigation](https://prompt.studio/docs/references/workbench/navigation/). The [Workbench cookbook](https://prompt.studio/docs/guides/extensions/workbench-cookbook/) has worked examples.

## Choose a structure

| Need | Pattern |
| --- | --- |
| Searchable domain objects | Resource kind, resource page, and command-palette provider |
| Fixed sections of one page, such as Files and Changes | `<Tabs>` with a `<Tab>` for each, in the page's view |
| Navigation beside an editor | `<Panel side="left">` with a `Tree` |
| Properties or details of what the page shows | `<Panel side="right">` with `Controls` or `File` |
| Items to compare, or to go through one after the other | A page with the list, and the open item in a `Panel` beside it |
| An item that must stay open while people visit other pages | `definePlacement` in Side or Secondary |
| Standard forms | `Controls` with typed parameter definitions |
| Something that no component can show | A webview that uses the shared UI components |

The [resource reviewer](examples/resource-reviewer/extension.ts) combines these patterns. Its catalog drives tree navigation and palette results through the same page-target helper. Registering a resource kind alone does not provide search results or a destination. Preserve resource ownership and project fields when forwarding an existing resource.

## Declare a page

```ts
const reviewPage = definePage({
  id: "review",
  title: "Review",
  path: "review",
  mode: workbenchModes.project,
  parent: itemsPage.ref,
  resource: { kinds: [item.ref] },
  view: reviewer.ref,
});
```

- `view` is the only content of the page. Main always shows it as one full page.
- Declare `resource: { kinds }` when the route accepts a resource, and a `parent` with it. Pass `ResourceRef` with `type`, `id`, and optional `label`. Keep ownership fields intact. Do not build resource URIs in author code.
- The URL keeps the open `<Tab>` as `tab`. Link to a section with `tab: "changes"` in the page target. A page parameter cannot use that name.
- `reuseViewForResources: true` keeps the view open and passes it the next resource. Set it on a page with a `document` whose view lists the files, so the list does not reload when another file opens.

## Keep to one row of controls

Space above the content is scarce. One row holds the tabs, saved views, search, filters, `Live` buttons and actions of a view. The host builds it.

- Write actions beside the main component, or in the `Tab` they belong to. Do not write a header or a toolbar for one or two buttons.
- Give an action a button only when people use it often on this view. Otherwise set `placement="menu"`, so that it is only in the menu of the page or tab.
- Do not repeat the page title in the content.
- Write the parts of a component, such as `Kanban.Toolbar`, only when their order must differ from the default.
- In a webview, put its own controls in one compact bar with `xs` buttons.

## Panel views

The typechecked [panel view example](examples/panel-view.tsx) and its [webview entry](examples/panel-view-entry.tsx) declare a composer page, persisted drafts, a reusable viewer, and recent-note switching. The save command returns caller-relative replacement navigation. The webview requests Main navigation through the public host capability. Copy both files together.

Declare a reusable browser or viewer with `definePlacement`, then reference it from `page.panelView`. Include both in the extension arrays. A static browser is a singleton. A binding opens each resource in its own tab, and needs an explicit `add` action for the chooser. Panel views keep their mode lifetime when Main navigates. Header choices never change tab acceptance.

A browser opens resources with a page target, which targets Main. A viewer switches itself with `{ kind: "viewer", operation: "switch", from: props.resource, resource: next }`. After creation, use `operation: "replace"`. The host captures the caller, project and deletion version. Do not send a placement identity or inspect host layout. A current Main landing can supply `page` and omit `from`; a Main resource can supply a compatible destination page. A panel viewer omits `page`. A switch to a resource already open elsewhere focuses that viewer without changing the caller.

Webviews receive viewer coordinates in `viewLocation`; `pageLocation` describes Main. A page without a resource can supply a breadcrumb label through `tab`. The page keeps its title before that view crumb. Page navigation items can use `intent: "restore"` to restore the page context; omit it to open the landing state. Memory never reserves a resource: if Side owns the remembered resource, restoring opens the landing state.

## Navigation

A page target changes location and selects the page's mode. Use an explicit nested `parent` page target for contextual breadcrumbs. The host does not infer destinations from a resource kind or view.

A panel target opens a panel while preserving the route and breadcrumbs. Its page or mode must be active. To enter an owner and open its panel together, use a compound target containing page and panel steps. All steps prepare before any state changes. Commands and links are standalone; complete command work before requesting navigation.

Omitted mode chrome keeps host navigation, including navigation owned by a custom mode. A replacement view or `false` overrides it. Shared mode panels retain mounted state across pages when declared `keep-mounted` and dispose when their owner is removed.

Commands and row activation callbacks request navigation with `ctx.navigation.open(target)` and return data. After committing deletion, call `await ctx.resources.removed(resource)`. The host removes clean resource bindings across clients and inactive pages. Other active resources stay selected. Dirty editors retain their draft and stop saving until explicitly closed. Keep missing-resource loads for disconnected clients and use update-only writes for existing documents.

## Closing

Static presence is `fixed`, `open`, or `closed`. Fixed panels cannot close. Open and closed are initial values; saved user choices win later.

Main shows a page, so it has no tab or close action. Closing a Side or Secondary tab preserves the route.

A webview declares `placement.close` and calls `host.call("placement.close", {})`. It supplies no placement identity. The host uses the same controller as native tabs and rejects closing fixed content and pages in Main.

Let the host derive tab and header visibility. Do not hide host chrome or build replacement tab bars to compensate for a host defect; report and fix that behavior in the platform.

Tab labels use explicit tab presentation, resource label, then view title. Close actions use the same label. Hiding a region preserves its instances; removing an owner disposes them.

## Provider refs and host pages

Export `qualifyRef(owner, ref)` from provider contract modules. It preserves command parameter/result types. Providers continue to register local definitions.

Use explicit ordinary page references for declared destinations. Use `ctx.resources.resolveOpenings` for bare resource links and `workbenchCommands.openDefaultPage` to return to the project’s configured default. In a mode that hides the project Sidenav, add a back control that runs `workbenchCommands.leaveMode`; it returns to where the user was before the mode. Page names and paths belong to the tool.

## Sidebar

Add rows to the project navigation with `defineNavigationItem`. List a page's items in its view, and keep the project navigation in place. Do not give a page a `content` tree of its own: page-owned [sidenav levels](https://prompt.studio/docs/references/extensions/navigation-and-bars/#sidenav-levels) are deprecated.

## Typed page params

Use `params` on a page for shareable filters, search text, sort choices, and time ranges. The types are `string`, `number`, `boolean`, and `string[]`, each with an optional matching default. Names use lowercase letters, digits, and hyphens and start with a letter. Do not reuse host URL selectors such as `resource`, `tab`, or `document`.

Pass `params` on a page navigation target to open a page with overrides. Navigation pushes history. In a webview, read params with `client.page.location()` and `client.page.params<T>()` from the [typed client](client-contracts.md), and listen with `client.page.subscribe(listener)`. Declare `page.params.update` to call `client.page.updateParams(patch)`. A `null` value resets a name to its default. Updates replace the current history entry, and only the extension that owns the active page can make them. The render-context `page` helper is deprecated.

Native query and load callbacks owned by the active page receive values in `renderer.pageParams` and rerun when params change. Params do not change panel layout, page state keys, or breadcrumbs. Invalid URL values fall back to defaults. Invalid params on a navigation target fail and leave the current page unchanged.

The [page params reference](https://prompt.studio/docs/references/extensions/webview-and-storage-api/#page-params) lists limits and error codes.
