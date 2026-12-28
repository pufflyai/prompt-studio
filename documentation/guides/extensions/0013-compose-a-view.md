# Compose a view

Build a page from Prompt Studio's own components with a few lines of JSX, using a small reading list as the example.

You start with a plain table. Then you add a button, a side panel, a link that follows your data, and an action for each article.

![Reading list table with search and filters in the row above it, Read next and Add article at the end, and a Sites panel beside the table.](../../images/compose-a-view.png)

The finished page. You declare what belongs on it, and Prompt Studio puts the controls in one row.

## What you need

Composed views need extension API 0.7.0. The current stable release, 0.53.0, has API 0.6.7, so it cannot load this example. Until 0.54.0 is out, use the latest [nightly build](../getting-started/0001-install.md#choose-an-update-channel).

If you have not built an extension before, start with [Write an extension](0001-authoring.md). It explains the project folder, commands and storage.

## Composed view or webview

Every view has one of two kinds.

| Kind | Use it for |
| --- | --- |
| `composed` | Tables, boards, lists, trees, forms, documents, chats and terminals. Prompt Studio draws them and adds search, filters, keyboard use and saved views. |
| `webview` | Something that no built-in component can show, such as a chart. It runs in an isolated frame as a normal web page. |

Start with a composed view. This guide uses only that kind. See [Webviews](../../references/extensions/0036-composed-views.md#webviews) for the other one, and for how to put buttons around it.

## 1. Create the package

Create a folder `~/reading-list` with a `src` folder in it. Every block with a file name on this page is a complete file from the [maintained Reading list example](../../../infra/local/extensions/reading-list/extension.ts).

Create `package.json` in `~/reading-list`.

```json file=package.json
{
  "name": "reading-list",
  "version": "0.1.0",
  "displayName": "Reading list",
  "description": "Collect articles for a project and see which sites they come from.",
  "publisher": "acme",
  "private": true,
  "type": "module",
  "main": "./extension.ts",
  "engines": {
    "pstdio": "^0.7.0"
  },
  "scripts": {
    "lint": "bun check"
  },
  "dependencies": {
    "@pstdio/sdk": "0.54.0-preview.sha-9c011202625f21261c76dbf67aa4e9523244dc5c",
    "react": "19.2.4"
  },
  "devDependencies": {
    "@types/bun": "1.4.4",
    "@types/react": "^19.0.0",
    "typescript": "6.0.2"
  },
  "icon": "BookOpen"
}
```

In the same folder, create `tsconfig.json` to enable JSX.

```json file=tsconfig.json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "lib": ["ES2022", "DOM"],
    "jsx": "react-jsx",
    "strict": true,
    "skipLibCheck": true,
    "noEmit": true,
    "types": ["bun"]
  },
  "include": ["*.ts", "src/**/*.ts", "src/**/*.tsx"]
}
```

Two things differ from an extension without JSX: `react` is a dependency, and `tsconfig.json` sets `"jsx": "react-jsx"`. The SDK version is a preview, because no stable SDK has API 0.7.0 yet.

Run `bun install` in the folder.

## 2. Write the data and commands

These files know nothing about buttons or panels. A command says what happens, and the view decides where people find it.

Create `src/articles.ts` to describe an article and read the saved list.

```ts file=src/articles.ts
import { type ExtensionStorageApi, eventRef } from "@pstdio/sdk/extensions";

export type Article = { id: string; title: string; url: string; read: boolean };

export const articlesChanged = eventRef<{ ids: string[] }>({ extensionId: "acme.reading-list", id: "changed" });

export async function readArticles(storage: ExtensionStorageApi) {
  const records = await storage.records.list();
  return records.map((record) => record.value as Article);
}
```

Create `src/commands.ts` to add articles and mark them as read.

```ts file=src/commands.ts
import { defineCommand, params } from "@pstdio/sdk/extensions";
import { type Article, articlesChanged } from "./articles";

export const addArticle = defineCommand({
  id: "add",
  title: "Add article",
  cli: true,
  params: {
    title: params.text({ label: "Title", required: true }),
    url: params.text({ label: "URL", required: true }),
  },
  async run(ctx, { title, url }) {
    const address = new URL(url);
    if (address.protocol !== "http:" && address.protocol !== "https:") {
      throw new Error("Enter an HTTP or HTTPS article URL.");
    }
    const article: Article = { id: ctx.storage.ids.create(), title, url: address.href, read: false };
    await ctx.storage.records.commit({
      operationId: ctx.storage.ids.create(),
      edits: [{ recordId: ctx.storage.records.id(article.id), replace: article }],
    });
    await ctx.events.emit(articlesChanged, { ids: [article.id] });
    return article;
  },
});

export const markRead = defineCommand({
  id: "mark-read",
  title: "Mark as read",
  cli: true,
  params: {
    // The host fills this in from the article whose menu was used.
    articleId: params.text({ label: "Article ID", required: true, resolvedFrom: "resource" }),
  },
  async run(ctx, { articleId }) {
    const recordId = ctx.storage.records.id(articleId);
    const record = await ctx.storage.records.read(recordId);
    if (!record.exists || record.deleted) throw new Error(`Article not found: ${articleId}`);
    await ctx.storage.records.commit({
      operationId: ctx.storage.ids.create(),
      edits: [{ recordId, set: { "/read": true } }],
    });
    await ctx.events.emit(articlesChanged, { ids: [articleId] });
    return { id: articleId, read: true };
  },
});
```

When someone chooses **Mark as read**, `resolvedFrom: "resource"` fills in `articleId` from the article whose menu was used. On the command line, pass `--article-id`.

## 3. Compose the page

The view grows in five small steps. Read them first, then copy the complete file at the end. The pictures use sample articles.

### Start with a table

`render` returns the content of the view. The smallest one is a table:

```tsx
export const readingList = defineView({
  id: "articles",
  title: "Reading list",
  body: {
    kind: "composed",
    render: () => <Table columns={columns} query={queryArticles} refreshEvents={[articlesChanged]} />,
  },
});
```

`query` returns the rows. It runs again when an event in `refreshEvents` arrives. The table comes with search, filters and display settings.

### Add a button

Write an `Action` beside the table:

```tsx
<>
  <Table columns={columns} query={queryArticles} refreshEvents={[articlesChanged]} />
  <Action subject="view" variant="primary" command={addArticle.ref} icon="plus" />
</>
```

`subject="view"` means that the action belongs to the whole view. The button's label is the command's title, and it opens a form for the command's parameters. It joins the row that already holds search and filters, so it takes no extra space.

![Add article button at the end of the row that holds search and filters.](../../images/compose-a-view-toolbar.png)

### Put a panel beside the table

```tsx
<Panel id="sites" title="Sites" icon="globe" side="right" defaultOpen size={{ defaultPx: 260, minPx: 180 }}>
  <Table columns={siteColumns} query={querySites} refreshEvents={[articlesChanged]} />
</Panel>
```

A `Panel` holds the same components as a view, and adds a button that opens and closes it. `defaultOpen` opens it the first time. People can close it and change its width, and Prompt Studio remembers their choice.

![Sites table open in a panel to the right of the reading list, with its button in the row above.](../../images/compose-a-view-panel.png)

### Follow the data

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

Use `Live` for buttons that depend on your data. It runs again when an event in `refreshEvents` arrives. Returning `null` shows nothing.

![Read next link with the title of the first unread article, beside Add article.](../../images/compose-a-view-live.png)

### Give each article an action

An action on an article belongs to the article, not to this table. Declare it on the resource kind:

```tsx
export const articleKind = defineResourceKind({
  id: "article",
  label: "Article",
  actions: [{ command: markRead.ref, icon: "check", when: { metadata: { read: false } } }],
});
```

The command then appears in the menu of every article, wherever your extension shows one. `when` compares the article's `metadata`, so **Mark as read** shows only for unread articles.

A row needs a `resource`, or Prompt Studio does not know that it is an article. The query in the complete file sets it.

![Menu on the Bun SQLite row with the Mark as read action.](../../images/compose-a-view-row-action.png)

### The complete file

Create `src/views.tsx` with the resource kind, the view, its page and a sidebar entry.

```tsx file=src/views.tsx
import {
  defineNavigationItem,
  definePage,
  defineResourceKind,
  defineView,
  workbenchModes,
} from "@pstdio/sdk/extensions";
import { Action, Live, Panel, Table } from "@pstdio/sdk/extensions/components";
import { articlesChanged, readArticles } from "./articles";
import { addArticle, markRead } from "./commands";

export const articleKind = defineResourceKind({
  id: "article",
  label: "Article",
  actions: [{ command: markRead.ref, icon: "check", when: { metadata: { read: false } } }],
});

export const readingList = defineView({
  id: "articles",
  title: "Reading list",
  body: {
    kind: "composed",
    render: () => (
      <>
        <Table
          refreshEvents={[articlesChanged]}
          columns={[
            { id: "title", label: "Title" },
            { id: "url", label: "URL" },
            { id: "read", label: "Read", type: "boolean" },
          ]}
          query={async (ctx) => {
            const articles = await readArticles(ctx.storage);
            return {
              rows: articles.map(({ id, title, url, read }) => ({
                id,
                values: { title, url, read },
                resource: {
                  type: articleKind.id,
                  id,
                  label: title,
                  extensionId: ctx.extensionId,
                  projectId: ctx.projectId,
                  metadata: { read },
                },
              })),
            };
          }}
        />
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
        <Action subject="view" variant="primary" command={addArticle.ref} icon="plus" />
        <Panel id="sites" title="Sites" icon="globe" side="right" defaultOpen size={{ defaultPx: 260, minPx: 180 }}>
          <Table
            refreshEvents={[articlesChanged]}
            columns={[
              { id: "site", label: "Site" },
              { id: "count", label: "Articles", type: "number" },
            ]}
            query={async (ctx) => {
              const counts = new Map<string, number>();
              for (const { url } of await readArticles(ctx.storage)) {
                const site = new URL(url).hostname;
                counts.set(site, (counts.get(site) ?? 0) + 1);
              }
              return { rows: [...counts].map(([site, count]) => ({ id: site, values: { site, count } })) };
            }}
          />
        </Panel>
      </>
    ),
  },
});

export const readingPage = definePage({
  id: "reading-list",
  title: "Reading list",
  path: "reading-list",
  icon: "book-open",
  mode: workbenchModes.project,
  view: readingList.ref,
});

export const readingNavigation = defineNavigationItem({
  id: "reading-list",
  label: "Reading list",
  icon: "book-open",
  owner: workbenchModes.project,
  action: { kind: "page", page: readingPage.ref },
});
```

The page names the view it shows. The navigation item adds **Reading list** to the project sidebar.

Create `extension.ts` in `~/reading-list`. It lists everything the extension adds.

```ts file=extension.ts
import { defineExtension } from "@pstdio/sdk/extensions";
import { addArticle, markRead } from "./src/commands";
import { articleKind, readingList, readingNavigation, readingPage } from "./src/views";

export default defineExtension({
  resourceKinds: [articleKind],
  commands: [addArticle, markRead],
  views: [readingList],
  pages: [readingPage],
  navigationItems: [readingNavigation],
});
```

## 4. Check and install it

```sh
cd ~/reading-list
bun run lint
pst extensions check ~/reading-list
```

The check prints `Errors: 0`. Then install it from a project folder and add some articles:

```sh
cd ~/my-tools
pst extensions add ~/reading-list
pst acme.reading-list add --title "Bun docs" --url https://bun.sh/docs
pst acme.reading-list add --title "React" --url https://react.dev
```

Open the project in the dashboard and choose **Reading list**:

1. The table shows both articles, and **Sites** lists one article for each site.
2. Choose **Add article** and save a third one. The table and the panel both update.
3. Right-click the article named by **Read next**, or open the menu at the end of its row, and choose **Mark as read**.
4. **Read next** now names the next unread article.

## Rules that are easy to miss

`render` looks like a React component, but Prompt Studio runs it once, when the extension loads, and keeps the resulting layout. That explains most surprises:

- Hooks such as `useState` do not work in it. Use `Live` for changing data, or a webview for custom interaction.
- HTML elements such as `<div>` are refused. The error names the element.
- Your own components are not rendered. Call them as functions: `{articleActions()}`, not `<ArticleActions />`.
- A view can have one `Live`. It can return several actions.
- Do not build a header or a toolbar for one or two buttons. Tabs, search, filters and actions share one row.

Hiding an action is not a permission check. People and agents can still run the command with `pst`, so check permissions in the command itself.

## Next steps

- Look up every component in [Composed views](../../references/extensions/0036-composed-views.md).
- Split a page into sections with [`Tabs`](../../references/extensions/0036-composed-views.md#tabs).
- Move the parts of a component, such as its toolbar, with [its parts](../../references/extensions/0036-composed-views.md#arrange-the-parts-of-a-component).
- Show comments under a document with [`Activity`](../../references/extensions/0036-composed-views.md#activity-under-a-document).
- See more layouts in the [workbench cookbook](0002-workbench-cookbook.md).

*Updated at: 2026-12-28*
