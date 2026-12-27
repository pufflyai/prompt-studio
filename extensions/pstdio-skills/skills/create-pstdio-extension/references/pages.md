# Pages and panels

A page owns a route, its routed resource, and page panels. A view supplies content. A mode owns shared panels, region policy, and chrome. Use Main, Side, and Secondary for panels; use `navigationItems` and `navigationTrees` for Sidenav content.

The public contracts are [Workbench composition](https://prompt.studio/docs/references/extensions/contextual-workbench-composition/), [Navigation and layout state](https://prompt.studio/docs/references/extensions/navigation-and-layout-state/), [Modes and layout](https://prompt.studio/docs/references/extensions/modes-and-layout/), and [Workbench navigation](https://prompt.studio/docs/references/workbench/navigation/). The [Workbench cookbook](https://prompt.studio/docs/guides/extensions/workbench-cookbook/) has worked examples.

## Choose a structure

| Need | Pattern |
| --- | --- |
| Searchable domain objects | Resource kind, resource page, and command-palette provider |
| Navigation beside an editor | Native tree inside `renderView` using `Panel` |
| Properties belonging to the current view | Attached controls view |
| Independent auxiliary content | Side or Secondary Panel |
| Controls tightly coupled to a preview | Toolbar inside the Main webview |
| Standard forms | Native controls with typed parameter definitions |
| Custom interactive content | Webview using exported shared UI components |

Compose controls alongside the body in JSX. A child panel stays with its owning view. Keep menus out of workbench chrome. Use an independent panel when the content has its own lifecycle or needs to remain available beyond that view. A preview's local toolbar is part of its content, not another panel.

The [resource reviewer](examples/resource-reviewer/extension.ts) combines these patterns. Its catalog drives tree navigation and palette results through the same page-target helper. Registering a resource kind alone does not provide search results or a destination. Preserve resource ownership and project fields when forwarding an existing resource.

## Resource and Main presentation

Declare `resource: { kinds }` when the route accepts a resource. Pass `ResourceRef` with `type`, `id`, and optional `label`. Keep ownership fields intact. Do not build resource URIs in author code.

Choose Main separately:

- `main: { kind: "view", presentation: "page", view, cardinality }` renders one routed page or resource without a tab strip, Add, Close, Pin, or drop targets. Navigation replaces its content. Omit `presentation` or use `"tabs"` for a tabbed Main. Resource pages declare a `parent` for navigation.
- `main: { kind: "panels", empty }` renders peer Main panels and shows the empty view when none are open. A routed workspace remains the page context while its file panels change.

Additional page `slots` and mode placements both use `item`. A static item has `kind: "view"`, `view`, and `presence`. A binding item has `kind: "binding"` and `binding: { kinds, view, cardinality, add? }`. The same region, mounting, and tab rules apply to both.

`cardinality: "one"` rebinds one instance. `"many"` retains separate resource instances. Use `open: "pin"` to retain a tab or `"preview"` to permit replacement. Generated references such as `page.panels.inspector` identify page slots.

## Panel views

The typechecked [panel view example](examples/panel-view.tsx) and its [webview entry](examples/panel-view-entry.tsx) declare a tabless composer, persisted drafts, a reusable viewer, and recent-note switching. The save command returns caller-relative replacement navigation. The webview requests Main navigation through the public host capability. Copy both files together.

Declare a reusable browser or viewer with `definePlacement`, then reference it from `page.panelView`. Include both in the extension arrays. A static browser is a singleton; a many-resource binding provides separate viewers and needs an explicit `add` action for the chooser. Panel views keep their mode lifetime when Main navigates. Header choices never change tab acceptance.

A browser opens resources with a page target, which targets Main. A viewer switches itself with `{ kind: "viewer", operation: "switch", from: props.resource, resource: next }`. After creation, use `operation: "replace"`. The host captures the caller, project and deletion version. Do not send a placement identity or inspect host layout. A current Main landing can supply `page` and omit `from`; a Main resource can supply a compatible destination page. A panel viewer omits `page`. A switch to a resource already open elsewhere focuses that viewer without changing the caller.

Webviews receive viewer coordinates in `viewLocation`; `pageLocation` describes Main. A resource-free page can supply a view breadcrumb label through `main.tab`. The page keeps its title before that view crumb. Page navigation items can use `intent: "restore"` to restore the page context; omit it to open the landing state. Memory never reserves a resource: if Side owns the remembered resource, restoring opens the landing state.

Use `replaces: [oldPageSlotRef]` on an independent placement when migrating a public page slot. Keep and deprecate the old exported ref. The host migrates saved owners and resolves old links. Do not register duplicate hidden slots or redirect through a webview.

## Navigation

A page target changes location and selects the page's mode. Use an explicit nested `parent` page target for contextual breadcrumbs. The host does not infer destinations from a resource kind or view.

A panel target opens a panel while preserving the route and breadcrumbs. Its page or mode must be active. To enter an owner and open its panel together, use a compound target containing page and panel steps. All steps prepare before any state changes. Commands and links are standalone; complete command work before requesting navigation.

Omitted mode chrome keeps host navigation, including navigation owned by a custom mode. A replacement view or `false` overrides it. Shared mode panels retain mounted state across pages when declared `keep-mounted` and dispose when their owner is removed.

Commands and row activation callbacks request navigation with `ctx.navigation.open(target)` and return data. After committing deletion, call `await ctx.resources.removed(resource)`. The host removes clean resource bindings across clients and inactive pages. Other active resources stay selected. Dirty editors retain their draft and stop saving until explicitly closed. Keep missing-resource loads for disconnected clients and use update-only writes for existing documents.

## Closing

Static presence is `fixed`, `open`, or `closed`. Fixed panels cannot close. Open and closed are initial values; saved user choices win later.

A Main view with `presentation: "page"` has no header, resource tab, or close action. Presentation is independent of cardinality. Tabbed Main keeps its header, normal tabs, and close actions; closing the last resource follows the declared parent. Closing an auxiliary panel preserves the route. `openOn: "page-resource"` opens a matching binding on page navigation. Closing it keeps it closed until another navigation opens it.

A webview declares `placement.close` and calls `host.call("placement.close", {})`. It supplies no placement identity. The host uses the same controller as native tabs and rejects closing fixed content, including single-resource Main views.

Let the host derive tab and header visibility. Do not hide host chrome or build replacement tab bars to compensate for a host defect; report and fix that behavior in the platform.

Tab labels use explicit tab presentation, resource label, then view title. Close actions use the same label. Hiding a region preserves its instances; removing an owner disposes them.

## Provider refs and host pages

Export `qualifyRef(owner, ref)` from provider contract modules. It supports nested page-panel refs and preserves command parameter/result types. Providers continue to register local definitions.

Use explicit ordinary page references for declared destinations. Use `ctx.resources.resolveOpenings` for bare resource links and `workbenchCommands.openDefaultPage` to return to the project’s configured default. In a mode that hides the project Sidenav, add a back control that runs `workbenchCommands.leaveMode`; it returns to where the user was before the mode. Page names and paths belong to the tool.

## Sidenav levels

The public contract is [Sidenav levels](https://prompt.studio/docs/references/extensions/navigation-and-bars/#sidenav-levels).

> **Deprecated.** Do not give a page its own `content` tree in new extensions. Keep the project navigation in place: own its rows with the mode, list a page's items in its main view, and show what belongs to one resource inside its view with [`<Panel>` or `<Include>`](https://prompt.studio/docs/references/extensions/composed-views/#compose-actions-and-panels). Existing trees keep working for now. Tickets and workspaces no longer use one.

A page-owned content navigation tree starts a sidenav level. Its sections replace the mode content while that page or any child location is open. The nearest owner in the page location parent chain wins, so levels can nest. Pages with only header or footer trees do not start a level.

This extension adds a Recipes row to the project navigation. The row opens the Recipes page. That page owns the `recipe-list` tree, so the recipes replace the project navigation. Opening a recipe keeps the level, because the Recipe page declares Recipes as its parent.

```ts
import {
  defineExtension,
  defineNavigationItem,
  defineNavigationTree,
  definePage,
  defineResourceKind,
  defineView,
  workbenchModes,
} from "@pstdio/sdk/extensions";

const recipe = defineResourceKind({ id: "recipe", label: "Recipe", icon: "chef-hat" });
const recipes = [
  { id: "pancakes", title: "Pancakes" },
  { id: "ramen", title: "Ramen" },
];

const recipeView = defineView({
  id: "recipe",
  title: "Recipe",
  body: { kind: "controls", query: async () => ({ values: {} }) },
});

// Opening this page starts the Recipes level.
const recipesPage = definePage({
  id: "recipes",
  title: "Recipes",
  path: "recipes",
  mode: workbenchModes.project,
  main: { kind: "panels", empty: recipeView.ref },
  slots: [],
});

// A child page keeps the Recipes level open through its declared parent.
const recipePage = definePage({
  id: "recipe",
  title: "Recipe",
  path: "recipe",
  mode: workbenchModes.project,
  parent: recipesPage.ref,
  resource: { kinds: [recipe.ref] },
  main: { kind: "view", view: recipeView.ref, cardinality: "one" },
  slots: [],
});

const recipeList = defineView({
  id: "recipe-list",
  title: "Recipes",
  body: {
    kind: "tree",
    body: async () => [
      {
        id: "recipes",
        label: "Recipes",
        collapsible: false,
        nodes: recipes.map(({ id, title }) => {
          const resource = { type: recipe.id, id, label: title };
          return {
            id,
            label: title,
            icon: "chef-hat",
            resource,
            target: { kind: "page", page: recipePage.ref, resource },
          };
        }),
      },
    ],
  },
});

export default defineExtension({
  resourceKinds: [recipe],
  views: [recipeView, recipeList],
  pages: [recipesPage, recipePage],
  navigationItems: [
    // The main level shows one row that opens the level.
    defineNavigationItem({
      id: "recipes",
      owner: workbenchModes.project,
      slot: "content",
      label: "Recipes",
      icon: "chef-hat",
      group: "",
      action: { kind: "page", page: recipesPage.ref },
    }),
  ],
  navigationTrees: [
    // A page owner starts a level instead of adding rows to the project navigation.
    defineNavigationTree({
      id: "recipe-list",
      owner: recipesPage.ref,
      slot: "content",
      view: recipeList.ref,
      resourceScope: "project",
    }),
  ],
});
```

The header and footer keep the mode's sections, followed by the sections of every open level from the outermost inward. Header rows therefore stay visible in nested levels. Rows that users drag into the header or footer also stay there inside levels. Users leave a level through the breadcrumb or browser history; the Sidenav adds no Back row. Users can hide and reorder a level's labeled sections, but its rows keep the order their owner gives them.

For example, Notes contributes one mode-owned navigation item opening its Notes page. Its note-list tree is owned by that page. Notes are top-level rows in a section with a New note action. A compound target opens the Notes page and pins the chosen note panel; the location remains in the Notes level. To add sections at the main level, own them with the mode instead of a page.

## Typed page params

Use `params` on a page for shareable filters, search text, sort choices, and time ranges. The types are `string`, `number`, `boolean`, and `string[]`, each with an optional matching default. Names use lowercase letters, digits, and hyphens and start with a letter. Do not reuse host URL selectors such as `resource`, `section`, or `document`.

Pass `params` on a page navigation target to open a page with overrides. Navigation pushes history. In a webview, read params with `client.page.location()` and `client.page.params<T>()` from the [typed client](client-contracts.md), and listen with `client.page.subscribe(listener)`. Declare `page.params.update` to call `client.page.updateParams(patch)`. A `null` value resets a name to its default. Updates replace the current history entry, and only the extension that owns the active page can make them. The render-context `page` helper is deprecated.

Native query and load callbacks owned by the active page receive values in `renderer.pageParams` and rerun when params change. Params do not change panel layout, page state keys, or breadcrumbs. Invalid URL values fall back to defaults. Invalid params on a navigation target fail and leave the current page unchanged.

Page params need SDK 0.44 or newer. The [page params reference](https://prompt.studio/docs/references/extensions/webview-and-storage-api/#page-params) lists limits and error codes.
