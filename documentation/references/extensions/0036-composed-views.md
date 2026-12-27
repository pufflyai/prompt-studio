# Composed views

Look up the JSX elements that place actions, panels, and live content around a view. They need extension API 0.7.0 or later.

## Compose actions and panels

Write commands and queries without importing React. Compose their controls inside the view that owns the content. The extension exports the rendered view in `views`. There is no separate menu or panel list.

```tsx
import { Action, Panel, renderView } from "@pstdio/sdk/extensions/components";

const ticketEditor = renderView(editor, body => (
  <>
    <Action subject={ticket.ref} command={archive.ref} icon="archive"
      when={{ metadata: { archived: false } }} />
    <Panel id="ticket.properties" view={properties.ref} side="right" />
    {body}
  </>
));

export default defineExtension({
  views: [ticketEditor, properties],
  commands: [archive],
  resourceKinds: [ticket],
});
```

A panel opens at 320 pixels. Give it a `size`, such as `size={{ defaultPx: 220, minPx: 160, maxPx: 400 }}`, when its content needs another width. A width that the user sets is kept. `defaultOpen` opens a panel only while the view keeps at least 320 pixels for its body, in the order you declare the panels. Users can still open the others. A panel that shows a tree and does not open by default has no button while its tree is empty.

The buttons for panels and actions placed before the body sit in the header. Buttons placed after it sit in a bar at the bottom. For a canvas or another view that fills its space, `toggle="floating"` on `Panel` and `placement="floating"` on `Action` put them over the body instead. A panel's button floats at the panel's side and actions float at the right. While a panel is open, its button is hidden and the panel shows its name with a close button.

```tsx
<Panel id="layers" view={layers.ref} side="left" defaultOpen toggle="floating" />
<Action subject="view" command={create.ref} icon="plus" placement="floating" />
```

In a narrow view, an open panel lies over the body.

Include the body exactly once. Use `subject="view"` for a control scoped to this view, `subject="selection"` for selected text, and a resource kind for controls on that resource and its rows. Resource checks use the clicked row. Requests keep that resource through the parameter dialog. Use `disabledWhen={{ metadata: { writable: false } }}` and a localized `disabledReason` to explain read-only access. Commands must check current permissions before writing.

`Action` accepts resource kinds of its own extension, plus `workbenchResourceKinds.session` and `workbenchResourceKinds.workspace`. It does not accept `workbenchResourceKinds.project` or another extension's resource kind. Keep `menus` for commands on those resources, including public menu slots of other extensions.

The template is read once, when the extension loads. Use elements, fragments and conditions. Your own wrapper components are not rendered, so call them as functions. Text outside an element fails the import. If a composed action, panel or `Live` fails validation when the extension registers, the host drops only that element. It reports `invalid_view_content` with the field path and the command, panel or resource kind.

An optional `Action` child function can arrange the icon and label with fragments, `Row` and `Column`. The host accepts a bounded, serializable layout. Put arbitrary DOM and hooks in an isolated React entry. Neither the command nor the data source needs to know how the action appears.

### Views and filters in the same row

A board, list or table shows a bar with its saved views, search, filters and display settings. Place `Views` and `Filters` to put them in the view's own row, beside its actions. `Filters` also holds search and display settings. `Spacer` pushes the controls after it to the end of the row, and `variant="primary"` gives the main action a filled button.

```tsx
import { Action, Filters, renderView, Spacer, Views } from "@pstdio/sdk/extensions/components";

const workspaces = renderView(list, body => (
  <>
    <Filters />
    <Views />
    <Spacer />
    <Action subject="view" variant="primary" command={createWorkspace.ref} icon="plus" />
    {body}
  </>
));
```

Place each at most once. A part that you leave out stays in the collection's bar. The host drops `Views` and `Filters` from other kinds of view and reports `invalid_view_content`.

### Activity under a document

Place `Activity` after the body to show the comments and changes of the open resource under it. The body and its Activity scroll as one page. Declare `activity` on the resource kind first.

```tsx
import { Activity, renderView } from "@pstdio/sdk/extensions/components";

const note = renderView(editor, body => (
  <>
    {body}
    <Activity />
  </>
));
```

A view that places `Activity` has no Activity button in its header. Use it once per view.

### Several views in one panel

Place `Include` before or after the body to show another view of your extension for the same resource. They scroll as one page. For example, a properties panel can list the resource's links under its fields:

```tsx
import { Include, renderView } from "@pstdio/sdk/extensions/components";

const details = renderView(properties, body => (
  <>
    {body}
    <Include view={links.ref} />
  </>
));
```

A view whose panel includes a tree has no separate Resources button. The host drops an `Include` of the view itself or of another extension's view and reports `invalid_view_content`.

### Live content

Place `Live` inside `renderView` for data-dependent controls. Its async child receives the resource and may return `Section` and `NavigationAction` elements. The view owns this query wherever it mounts. Only the title and indicator belong in the tab. Render tree and collection row controls with `renderTreeRow` and `renderGroup` in the row presentation. `renderGroup` rejects `iconColor` and `selected` because group menus cannot show them. The existing row wire format stays compatible. Keep query and storage helpers free of UI imports.

Older installed packages can still supply `menus`, `menuSlots`, `defineViewMenu` and `viewMenus` during deprecation. Remove these declarations as each view migrates. New code should register controls separately only for resources that `Action` does not accept.

## Compose a view in React

### Compose native views

Use `@pstdio/sdk/extensions/components` in a React 19 extension. Keep data reads and operations in ordinary TypeScript modules. In a separate TSX module, use `composeView` to arrange live React elements. Connect the two at registration with `defineComponentView`. Keep the old view ID, title, header, source callbacks and settings to preserve navigation, saved views and actions.

```tsx
// presentation.tsx
import { composeView, Row } from "@pstdio/sdk/extensions/components"

export const itemsPresentation = composeView(
  "kanban",
  ({ toolbar, content, dialog }) => <>{content}{toolbar}{dialog}</>,
  ({ heading, title, properties }) => <><Row>{heading}{title}</Row>{properties}</>,
)
```

```ts
// views.ts
import { defineComponentView } from "@pstdio/sdk/extensions/components"
import { itemsPresentation } from "./presentation"
import { queryItems, attributes, moveItem } from "./items-board"

export const items = defineComponentView({
  id: "items",
  title: "Items",
  presentation: itemsPresentation,
  source: { query: queryItems, queryMode: "paged", initialPageSize: 50, attributes, onMove: moveItem },
})
```

The example puts the toolbar below the content and the heading beside the title. In the layout callback, use each part exactly once. Compose fragments, `Row` and `Column` in pure functions. The optional second callback for a board controls the contents of a card. Omit it for the default card. Existing `defineView` declarations keep their default layouts.

| View | Parts in default order |
| --- | --- |
| `kanban` | `toolbar`, `content`, `dialog` |
| Board card | `heading`, `title`, `properties` |
| `resourceList` | `toolbar`, `content`, `dialog` |
| `dataTable` | `toolbar`, `content`, `pagination` |
| `tree` | `header`, `navigation`, `search`, `notice`, `nodes`, `footer`, `dialogs` |
| `controls` | `notice`, `actions`, `fields`, `footer` |
| `file` | `header`, `editor` |
| `chat` | `transcript`, `composer` |
| `terminal` | `unavailable`, `session` |
| `actionBar` | `actions`, `notice` |

The extension evaluates the layout once at declaration time. The host validates part names and groups before mounting live components. Each layout can have up to 32 nodes and five nested groups. Only the structure travels with view metadata. The host retains input focus, keyboard and drag handling, document saves, chat streams and terminal sessions. Parts can be empty, for example when the terminal is unavailable or the user has hidden a toolbar.

Use the isolated entry below for hooks, custom DOM, per-record logic or custom event handlers. Both approaches can read the same data through existing extension callbacks or authorized commands.

### Compose a custom component in an isolated view

Use `defineReactView` from `@pstdio/sdk/extensions` to register the entry module. Register its result in `views` and use its `ref` in a page or placement as usual. The host checks the same package asset and capabilities as for `defineView` with `kind: "webview"`. Existing declarations keep working. No extension JSX executes in the workbench.

```ts
import { defineReactView, packageAsset } from "@pstdio/sdk/extensions"

export const itemsView = defineReactView({
  id: "items",
  title: "Items",
  entry: packageAsset("./items.tsx", import.meta.url),
  capabilities: ["commands.query"],
})
```

Export a React component with `createReactView` in the entry module. Install matching React and React DOM versions and the `@tanstack/react-query` peer in your extension. The board example also uses `@chakra-ui/react` and `@pstdio/ui`. The SDK mounts one root per view, subscribes to host props, and releases subscriptions and queries on unmount. The component receives `host`, the current `props`, `files`, `page`, `locale` and `t`. Host prop updates preserve local state. Key state specific to a resource by that resource's identity.

In this example, the extension's `useItems` hook calls an authorized command using the webview client and supplies board props. The command can read an indexed source with `defineCollectionSource`. The hook maps the results into rows, actions and paging controls. The view imports no storage code. Scope the storage key to the project and view.

```tsx
import "@pstdio/ui/style.css"
import { Stack } from "@chakra-ui/react"
import { createReactView } from "@pstdio/sdk/extensions/react"
import { ChakraProvider, psTheme } from "@pstdio/ui"
import { Board } from "@pstdio/ui/kanban-renderer"
import { useItems } from "./use-items"

export default createReactView(({ host, props }) => {
  const board = useItems(host, props.projectId)
  return (
    <ChakraProvider value={psTheme}>
      <Board {...board} renderCard={(row, body) => <article aria-label={row.title}>{body}</article>}>
        {({ toolbar, content, dialog }) => (
          <Stack height="full" minH="0" gap="0" overflow="hidden">
            {toolbar}
            {content}
            {dialog}
          </Stack>
        )}
      </Board>
    </ChakraProvider>
  )
})
```

Give custom layouts a bounded, flexible content area for scrolling. Render each part once. The default layout works without children. Use `useBoardParts(board)` to place the same parts directly in your own component. The `renderCard` callback runs only for mounted cards, inside the existing keyboard, drag, context menu and activation controls. Returning the provided body preserves the default badges and editing controls. The third argument to `renderCard` contains the live `heading`, `title` and `properties` elements. For custom layouts, `BoardFrame` provides the bounded scroll container and `BoardCardBody` renders card parts in the requested order.

| Component | Import from | Available parts |
| --- | --- | --- |
| `Board` | `@pstdio/ui/kanban-renderer` | `toolbar`, `content`, `dialog` |
| `ResourceList` | `@pstdio/ui/kanban-renderer` | `toolbar`, `content`, `dialog` |
| `DataTable` | `@pstdio/ui/data-table` | `toolbar`, `content`, `pagination` in display and edit modes |

Compose these with other components such as `TreeList` or `SettingsGroup` from `@pstdio/ui`. Existing `KanbanRenderer` and `ResourceListRenderer` imports retain their behavior. A standalone React component does not register a collection or migrate a saved view. Keep the existing collection declaration for workbench discovery and saved-view identity.

## View-owned menu headers

From extension API 0.5.1, declare `header: { view: toolbar.ref }` on a view
alongside its `body`. The toolbar is another declared view, using a native body or
a bounded webview. Header references must name an available view and cannot form
cycles.

The header hosts a declared companion such as a search field. Put actions and panel toggles inside the owning view. Breadcrumbs and tabs present navigation and page identity.

The companion header inherits its owning live instance’s resource, project,
workspace and page context. Switching tabs shows the selected instance’s header;
moving that instance preserves its header guest and local state. Header commands
use that instance even when another panel has focus. Use existing page params or
extension-owned state when the header and body share search or filters.

A custom header webview owns its styling inside the iframe. Import
`@pstdio/ui/style.css`, mount the shared theme provider, and use compact shared
controls in a bounded row that centers its children vertically. Allow search
fields to shrink when the owning view moves to a narrower panel.

Webview popovers and dialogs cannot escape their iframe. Header controls that
need a larger surface should open a declared single-view page with
`navigation.open({ kind: "dialog", page })`; the host owns the modal, and the
content can close it with `placement.close`. A native `actionBar` body is also available for host-rendered buttons
and menus inside a view. For an attached view, pass `side="left"` or `side="right"` on its `Panel` element.

Resource pages with navigation expose only their own page navigation as a
Resources menu when tabbed. Standalone pages continue to use the routed project
navigation. Focusing an auxiliary tab does not replace that navigation; its
resource, expansion, selection, search and scroll remain bound to its owner.

*Updated at: 2026-12-27*
