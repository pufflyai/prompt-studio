# Composed views

Look up how to build a view from Prompt Studio's own components. Composed views need extension API 0.7.0 or later.

## Two kinds of view

`defineView` takes an `id`, a `title`, an optional `icon` and a `body`. The body has one of two kinds.

| `body.kind` | Use it for | Where your code runs |
| --- | --- | --- |
| `composed` | Tables, boards, lists, trees, forms, documents, chats and terminals, with buttons and panels around them | `render` runs once, when the extension loads. Queries and commands run when people use the view. |
| `webview` | Something that no built-in component can show | In an isolated frame, as a normal web page |

Start with a composed view. Prompt Studio then provides search, filters, keyboard use, saved views and offline data. A [webview](#webviews) is the escape hatch for the rest.

```tsx
import { defineExtension, defineView } from "@pstdio/sdk/extensions";
import { Action, Table } from "@pstdio/sdk/extensions/components";

const articles = defineView({
  id: "articles",
  title: "Reading list",
  body: {
    kind: "composed",
    render: () => (
      <>
        <Table
          columns={[{ id: "title", label: "Title" }, { id: "url", label: "URL" }]}
          query={queryArticles}
          refreshEvents={[articlesChanged]}
        />
        <Action subject="view" variant="primary" command={addArticle.ref} icon="plus" />
      </>
    ),
  },
});

export default defineExtension({ views: [articles], commands: [addArticle] });
```

The components come from `@pstdio/sdk/extensions/components`. Declare `react` 19 as a dependency and `@types/react` as a development dependency, and set `"jsx": "react-jsx"` in `tsconfig.json`. An extension that has only webviews needs none of these.

## Components

A view holds one main component. Its `id`, saved views and links belong to the view's `id`.

| Component | Shows |
| --- | --- |
| `Table` | Rows and columns. See [Tables and boards](0037-tables-and-boards.md). |
| `Kanban` | A board with columns and cards |
| `List` | Resources in rows, with optional groups and child rows |
| `Tree` | Nested rows. `loadChildren` reads the rows under a row when it opens |
| `Controls` | A form |
| `File` | A document or code editor |
| `Chat` | A conversation. See [Native chat](0028-native-chat.md). |
| `Terminal` | A terminal. See [Terminal sessions](0022-terminal-sessions.md). |
| `ActionBar` | A rail of tools. See [Action bars](0038-navigation-and-bars.md#action-bars). |
| `Include` | Another view of your extension, such as a webview |

These go around the main component, or inside its toolbar.

| Component | Adds |
| --- | --- |
| `Action` | A button that runs a command |
| `Panel` | Content beside the view, with a button that opens and closes it |
| `Live` | Buttons that follow your data. Holds `Action`, and `Section` to group them. |
| `Tabs` | Sections of the view, one at a time. Holds [`Tab`](#tabs). |
| `Activity` | Comments and changes of the open resource |
| `Spacer` | Empty room in a toolbar. The controls after it move to the end. |

The template is read once, when the extension loads. Fragments, conditions and arrays work. Your own components are not rendered, so call them as functions: `{articleActions()}`. Hooks and HTML elements need a webview. The extension fails to load when a template breaks a rule, and the error names the view and the component.

## Compose actions and panels

```tsx
const ticket = defineView({
  id: "ticket",
  title: "Ticket",
  body: {
    kind: "composed",
    render: () => (
      <>
        <File load={loadTicket} save={saveTicket} />
        <Action subject="view" command={duplicate.ref} icon="copy" />
        <Panel id="properties" title="Properties" icon="sliders-horizontal" side="right">
          <Controls query={queryProperties} onValueChange={saveProperty} />
        </Panel>
      </>
    ),
  },
});
```

### What an action works on

`subject` is required.

| `subject` | Where the button appears | What the command receives |
| --- | --- | --- |
| `"view"` | With the page's buttons, or in the toolbar when you write it there | The view's resource, if any |
| `"row"` | In the menu of every row of a `Table`, `Kanban` or `List` | `rowId` |
| `"rows"` | Above a `Table`, while rows are selected | `rowIds` |
| `"selection"` | In the toolbar over selected text in an editor | `ctx.slot`. See [Editor selection actions](0029-editor-selection-actions.md). |

The label is the command's title. Set `label` for another one. An action with an icon shows only the icon, unless it has `variant="primary"`. The menu beside the page's name, or on the view's tab, lists every `"view"` action by its label. A button is an addition to that menu, not a replacement for it. Keep the button for an action that people use often on this view. Set `placement="menu"` for every other action, such as one that people rarely need, that no icon explains, or that would need a row of its own: it is then only in that menu. Where that menu is not shown, the action keeps its button: in a `Tab`, a `Panel`, a dialog, a status bar popover, a separate window, a fullscreen page, a panel without a header, and a mode that sets `chrome.nav`. A command with parameters opens a form with the action's label as its title. `destructive` marks an action for rows that removes data.

`when` and `disabledWhen` compare the metadata of the view's resource, such as `disabledWhen={{ metadata: { writable: false } }}`. Give a `disabledReason` to explain why. Hiding a button is not a permission check: people and agents can still run the command, so check permissions in the command.

### Panels

A panel opens at 320 pixels. Give it a `size`, such as `size={{ defaultPx: 220, minPx: 160, maxPx: 400 }}`, when its content needs another width. A width that the user sets is kept. `defaultOpen` opens a panel only while the view keeps at least 320 pixels for its body, in the order you declare the panels. Users can still open the others. A panel that shows a tree and does not open by default has no button while its tree is empty.

A panel holds the same components as a view. Its content is a view of its own with the id `<view id>.<panel id>`. To show a view that you already have, include it. The panel then uses the title, icon and saved state of that view:

```tsx
<Panel id="sites" side="right" defaultOpen>
  <Include view={sites} />
</Panel>
```

The buttons sit with the page's buttons at the top, wherever you write them beside the main component. For a canvas or another view that fills its space, `toggle="floating"` on `Panel` and `placement="floating"` on `Action` put them over the body instead. A panel's button floats at the panel's side and actions float at the right. While a panel is open, its button is hidden and the panel shows its name with a close button. In a narrow view, an open panel lies over the body.

![Chart that fills the view, with an open Sites panel on the left and a floating add button at the top right.](../../images/compose-a-view-floating.png)

The Sites panel is open, so its button is hidden. The add button floats at the top right.

## Tabs

Use `Tabs` when a view has a few fixed sections, such as the files and the changes of a workspace. Each `Tab` holds what a view can hold: a main component, actions and panels.

```tsx
const workspace = defineView({
  id: "workspace",
  title: "Workspace",
  body: {
    kind: "composed",
    render: () => (
      <>
        <Tabs default="changes">
          <Tab id="files" title="Files" icon="folder">
            <Tree body={queryFiles} />
          </Tab>
          <Tab id="changes" title="Changes" icon="git-compare">
            <Include view={changes} />
            <Action subject="view" command={discard.ref} icon="undo-2" />
          </Tab>
        </Tabs>
        <Action subject="view" command={rename.ref} icon="pencil" />
      </>
    ),
  },
});
```

`default` names the section that opens first. Without it, the first one opens. Every section needs an `id` and a `title`. A section loads when someone opens it.

Buttons share one row with the tabs. The row ends with the saved views, search and filters of the open section, then its `Live` buttons and actions. An action inside a `Tab` shows only while that section is selected. An action beside `Tabs` always shows. In the example, **Rename** is there in both sections.

`Tabs` is the whole main content of a view, so nothing else goes above or below it. Actions and panels can stand beside it. `Activity` and further `Tabs` cannot go with it, and a `Tab` or a `Panel` cannot hold `Tabs`.

The page's URL keeps the selected section as `tab`. To link to a section, name it in the target: `{ kind: "page", page: workspacePage.ref, resource, tab: "changes" }`. If the section no longer exists, the page opens with its `default` section.

## Actions on a resource

Declare what a resource offers on its kind. The actions appear in the menu of that resource wherever it is shown, such as its rows, its tab and its page.

```ts
import { defineResourceKind, extendResourceKind, workbenchResourceKinds } from "@pstdio/sdk/extensions";

const article = defineResourceKind({
  id: "article",
  label: "Article",
  actions: [
    { command: markRead.ref, icon: "check", when: { metadata: { read: false } } },
    { command: archive.ref, disabledWhen: { metadata: { locked: true } }, disabledReason: "This article is locked." },
  ],
});

const sessions = extendResourceKind({
  kind: workbenchResourceKinds.session,
  actions: [{ command: saveTranscript.ref, icon: "download" }],
});

export default defineExtension({
  resourceKinds: [article, sessions],
  commands: [markRead, archive, saveTranscript],
});
```

`extendResourceKind` accepts `workbenchResourceKinds.session` and `workbenchResourceKinds.workspace`. Projects and resources of other extensions cannot be extended. The command receives the resource as `ctx.resource`, and a parameter with `resolvedFrom: "resource"` is filled in from it.

When an entry breaks a rule, Prompt Studio leaves out that entry and `pst extensions check` reports `invalid_resource_action`.

## Keep to one row of controls

Space above the content is scarce. A view has one row for its tabs, saved views, search, filters, `Live` buttons and actions. The workbench puts them there, so you write no header or toolbar for it:

- Declare actions beside the component, or in the `Tab` they belong to. Do not add a bar that holds one button.
- Do not repeat the page's title in its content. The header already shows it.
- Show the details of an item in a panel beside the list when people compare items or go through several of them.

Write the parts of a toolbar yourself only to change their order.

## Arrange the parts of a component

Without children, a component has its normal layout. To change the layout, write its parts as children. List every part once. An error names the ones that are missing, so a table never loses its pagination by accident.

### Views and filters in the same row

The toolbar of a `Table`, `Kanban` or `List` has two parts of its own: `Filters`, with search, filters and display settings, and `Views`, with the saved views. Add your own controls between them.

```tsx
<Kanban query={queryArticles} attributes={attributes}>
  <Kanban.Toolbar>
    <Kanban.Views />
    <Kanban.Filters />
    <Spacer />
    <Action subject="view" variant="primary" command={addArticle.ref} icon="plus" />
  </Kanban.Toolbar>
  <Kanban.Content />
  <Kanban.Dialog />
</Kanban>
```

![One row above a board with the saved views All articles and Short reads, the search and filter buttons, and Add article at the end.](../../images/compose-a-view-views-and-filters.png)

A toolbar holds `Filters`, `Views`, `Spacer`, `Live`, and `Action` with `subject="view"`. An action that you write beside the component belongs to the page's buttons instead.

### Parts

| Component | Parts in their normal order |
| --- | --- |
| `Kanban` | `Toolbar`, `Content`, `Dialog` |
| `Kanban.Card`, inside `Kanban.Content` | `Heading`, `Title`, `Properties` |
| `List` | `Toolbar`, `Content`, `Dialog` |
| `Table` | `Toolbar`, `Content`, `Pagination` |
| `Tree` | `Header`, `Navigation`, `Search`, `Notice`, `Nodes`, `Footer`, `Dialogs` |
| `Controls` | `Notice`, `Actions`, `Fields`, `Footer` |
| `File` | `Header`, `Editor` |
| `Chat` | `Transcript`, `Composer` |

`Row` and `Column` group parts. This board has its toolbar below the content, and cards that show their badges above the title:

```tsx
<Kanban query={queryArticles} attributes={attributes}>
  <Kanban.Content>
    <Kanban.Card>
      <Row>
        <Kanban.Heading />
        <Kanban.Properties />
      </Row>
      <Kanban.Title />
    </Kanban.Card>
  </Kanban.Content>
  <Kanban.Toolbar />
  <Kanban.Dialog />
</Kanban>
```

![Board with its saved views, search and filters in a bar below the columns, and cards that show their badges above the title.](../../images/compose-a-view-native-view.png)

A layout can have up to 32 parts and five nested groups. Parts can be empty, for example when the user has hidden a toolbar.

## Activity under a document

Place `Activity` after the main component to show the comments and changes of the open resource under it. The document and its Activity scroll as one page. Declare `activity` and `resolveMany` on the resource kind first. Without a [`resolveMany` command](../sdk/0002-resources.md) that returns the resource, Activity shows "Resource not found or unavailable."

```tsx
const article = defineResourceKind({
  id: "article",
  label: "Article",
  activity: { comments: true, changes: true },
  resolveMany: resolveArticles.ref,
});

const notes = defineView({
  id: "notes",
  title: "Notes",
  body: {
    kind: "composed",
    render: () => (
      <>
        <Panel id="details" title="Details" side="right" defaultOpen size={{ defaultPx: 260 }}>
          <Controls query={queryDetails} />
        </Panel>
        <File load={loadNotes} save={saveNotes} />
        <Activity />
      </>
    ),
  },
});
```

A view that places `Activity` has no Activity button in its header. Use it once per view.

![Article notes with a comment and a comment box under the text, and a details panel on the right.](../../images/compose-a-view-activity.png)

## Several components in one view

Write a second component after the first to show both for the same resource. They scroll as one page. Give every component after the first an `id`. For example, a details panel can list related articles under its fields:

```tsx
<Panel id="details" title="Details" side="right">
  <Controls query={queryDetails} />
  <Tree id="related" body={queryRelated} />
</Panel>
```

The panel in the picture above uses this code. The article's fields come first, and **From the same site** is the tree.

The second component is as tall as its content. Use a `Tree`, `Controls` or `File`. A `Table` has no height of its own there and stays invisible. A view whose panel includes a tree has no separate Resources button.

`Include` shows a view that you defined elsewhere. Use it for a webview, or to share one view between pages.

## Live content

`Live` runs its function again when an event in `refreshEvents` arrives. Use it for buttons whose label, target or presence depends on your data. The function receives the same context as a query and returns `Action` elements, or `Section` elements that group them.

```tsx
<Live refreshEvents={[articlesChanged]}>
  {async (ctx) => {
    const next = (await readArticles(ctx.storage)).find((article) => !article.read);
    if (!next) return null;
    return (
      <Action
        id="open-next"
        label={`Read next: ${next.title}`}
        icon="arrow-up-right"
        open={{ kind: "href", href: next.url }}
      />
    );
  }}
</Live>
```

![Read next link with the title of the first unread article in the row above a table.](../../images/compose-a-view-live.png)

An action inside `Live` has no `subject`. It has either a `command` with optional `params`, or `open` with a [navigation target](0010-navigation-and-layout-state.md). It can also be `selected` or `disabled`. Return the action only when it applies, because `when` works outside `Live` only. Give each action an `id` when several run the same command. A view can have one `Live`. Its buttons sit in the same row as the view's other buttons.

## Popovers

A [status bar widget](0038-navigation-and-bars.md#status-bar-widgets) can open a view in a popover. When that view has a `Live` or an `Action` with `subject="view"` beside its component, the popover gets a header with the view's title, and shows these buttons as icons at its end. Buttons in a toolbar stay in the toolbar.

## Webviews

Use `kind: "webview"` for custom drawing, your own HTML, and React hooks. The page runs in an isolated frame. It reads data and runs commands through the [webview client](0005-webview-and-storage-api.md), and `capabilities` lists what it may use.

```ts
// views.ts
import { defineView, packageAsset } from "@pstdio/sdk/extensions";

export const readingTime = defineView({
  id: "reading-time",
  title: "Reading time",
  body: {
    kind: "webview",
    entry: packageAsset("./reading-time.tsx", import.meta.url),
    capabilities: ["commands.query"],
  },
});
```

`packageAsset` resolves the path from the file that calls it. To put buttons and panels around a webview, include it in a composed view:

```tsx
const readingTimePage = defineView({
  id: "reading-time-page",
  title: "Reading time",
  body: {
    kind: "composed",
    render: () => (
      <>
        <Include view={readingTime} />
        <Panel id="sites" side="left" defaultOpen toggle="floating" size={{ defaultPx: 280 }}>
          <Include view={sites} />
        </Panel>
        <Action subject="view" command={addArticle.ref} icon="plus" placement="floating" />
      </>
    ),
  },
});
```

### React in a webview

This entry reads the articles with a `readOnly` command and draws a bar for each one. It uses ordinary React and CSS:

```tsx
// reading-time.tsx
import { createWebviewClient } from "@pstdio/sdk/extensions";
import { createReactView, useWebviewCommandQuery, useWebviewVisibility } from "@pstdio/sdk/extensions/react";
import { useState } from "react";
import { articlesChanged } from "./articles";
import type { listArticles } from "./commands";

export default createReactView(({ host }) => {
  const [client] = useState(() => createWebviewClient<{ list: typeof listArticles }>(host));
  const query = client.commands.list.query(undefined, { events: [articlesChanged] });
  const { data = [] } = useWebviewCommandQuery(query, useWebviewVisibility());
  const longest = Math.max(1, ...data.map((article) => article.minutes));
  return (
    <main style={{ display: "flex", alignItems: "end", gap: 16, height: "100vh", padding: 24, boxSizing: "border-box" }}>
      {data.map(({ id, title, minutes }) => (
        <figure key={id} style={{ flex: 1, margin: 0, textAlign: "center", font: "12px system-ui" }}>
          <div style={{ height: `${(minutes / longest) * 50}vh`, borderRadius: 6, background: "#4c8dff" }} />
          <figcaption>{`${title}, ${minutes} min`}</figcaption>
        </figure>
      ))}
    </main>
  );
});
```

`useWebviewCommandQuery` runs the command again when `articlesChanged` arrives. `useCommandQuery` also reads commands, but you must add a `QueryClientProvider` yourself.

![Bar chart of six articles and their reading times in minutes.](../../images/compose-a-view-react-view.png)

Each bar is one article. The labels show the title and the reading time.

Export a React component with `createReactView` in the entry module. Install matching React and React DOM versions and the `@tanstack/react-query` peer in your extension. The board example also uses `@chakra-ui/react` and `@pstdio/ui`. The SDK mounts one root per view, subscribes to host props, and releases subscriptions and queries on unmount. The component receives `host`, the current `props`, `files`, `page`, `locale` and `t`. Host prop updates preserve local state. Key state specific to a resource by that resource's identity.

To customize a full board instead, use the `Board` component from `@pstdio/ui`. In the next example, the extension's `useItems` hook calls an authorized command using the webview client and supplies board props. The command can read an indexed source with `defineCollectionSource`. The hook maps the results into rows, actions and paging controls. The view imports no storage code. Scope the storage key to the project and view.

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

Webview popovers and dialogs cannot leave their frame. To show something larger, open a page in a dialog with `navigation.open({ kind: "dialog", page })`. The page can close it with `placement.close`.

*Updated at: 2026-12-29*
