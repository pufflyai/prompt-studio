# Compose a view

Put buttons, a side panel and live content around a view with a few lines of JSX, using a small reading list as the example.

You start with a plain table. Then you add a button, an action for each row, a side panel, and a link that follows your data. At the end you see how to move older menu declarations to this style.

![Reading list table with search and filters on the left of its toolbar, Read next and Add article on the right, and a Sites panel beside the table.](../../images/compose-a-view.png)

The finished page. Everything in the row above the table, and the **Sites** panel beside it, comes from one JSX template.

## What you need

This example uses composed views and Records on the SQLite branch. Build the host and SDK from the same commit, as described in [Write an extension](0001-authoring.md). Older hosts can report API 0.7.0 and still lack Records.

If you have not built an extension before, start with [Write an extension](0001-authoring.md). It explains the project folder, commands and storage.

## Choose an approach

There are three ways to build with React components. They answer different questions, and you can combine them.

| You want to | Use | Where your code runs |
| --- | --- | --- |
| Add buttons, panels or live links around a view | `renderView` | Once, when the extension loads. `Live` runs again when its data changes. |
| Move the built-in parts of a table, board or other native view, such as its toolbar | `composeView` with `defineComponentView` | Once, when the extension loads. |
| Draw something that no native view can draw | `defineReactView` with `createReactView` | In an isolated frame, as a normal React app with hooks and events. |

Start with a native view and `renderView`. Prompt Studio then gives you search, filters, keyboard use and saved views. Use a React view only for the part that needs it. `renderView` works around a React view too.

This guide uses `renderView`. See [Compose native views](../../references/extensions/0036-composed-views.md#compose-native-views) for the second approach and [Compose a custom component](../../references/extensions/0036-composed-views.md#compose-a-custom-component-in-an-isolated-view) for the third.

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

Two things differ from an extension without JSX: `react` is a dependency, and `tsconfig.json` sets `"jsx": "react-jsx"`. Use the SDK archive from the SQLite build in place of the published preview until it supports Records.

Run `bun install` in the folder.

## 2. Write the data and commands

These files know nothing about buttons or panels. That is the main idea: a command says what happens, and the view decides where people find it.

Create `src/articles.ts` to describe an article and read the saved list.

```ts file=src/articles.ts
import {
  defineResourceKind,
  type ExtensionContextBase,
  type ExtensionStorageApi,
  eventRef,
} from "@pstdio/sdk/extensions";

export type Article = { id: string; title: string; url: string; read: boolean };

export const articlesChanged = eventRef<{ ids: string[] }>({ extensionId: "acme.reading-list", id: "changed" });
export const articleKind = defineResourceKind({ id: "article", label: "Article" });

export async function readArticles(storage: ExtensionStorageApi) {
  const articles: Article[] = [];
  let after: string | undefined;
  do {
    const page = await storage.records.query({ kind: "article", limit: 100, after });
    for (const row of page.rows) articles.push(row.value as Article);
    after = page.next ?? undefined;
  } while (after);
  return articles;
}

// Actions check this metadata, so they can follow the article without a query of their own.
export const articleResource = (article: Article, ctx: Pick<ExtensionContextBase, "extensionId" | "projectId">) => ({
  type: articleKind.id,
  id: article.id,
  label: article.title,
  extensionId: ctx.extensionId,
  projectId: ctx.projectId,
  metadata: { read: article.read },
});
```

`articleKind` tells Prompt Studio that an article is a thing people can act on. `articleResource` describes one article. Its `metadata` holds the facts that an action may need to check.

Create `src/commands.ts` to add articles and mark them as read.

```ts file=src/commands.ts
import { projectRecordId } from "@pstdio/sdk/data";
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
    const article: Article = { id: ctx.storage.records.ids.create(), title, url: address.href, read: false };
    const id = projectRecordId(ctx.projectId, article.id);
    const result = await ctx.storage.records.commit({
      operationId: ctx.storage.records.ids.create(),
      localGuards: [{ id, at: null }],
      edits: [{ kind: "article", id, replace: article }],
    });
    if (result.state === "refused") throw new Error("Could not save this article.");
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
    const recordId = projectRecordId(ctx.projectId, articleId);
    const record = await ctx.storage.records.get(recordId);
    if (record?.kind !== "article") throw new Error(`Article not found: ${articleId}`);
    const result = await ctx.storage.records.commit({
      operationId: ctx.storage.records.ids.create(),
      observed: record.at,
      conditional: true,
      edits: [{ kind: "article", id: recordId, set: { "/read": true } }],
    });
    if (result.state === "refused") throw new Error("The article changed. Refresh and try again.");
    await ctx.events.emit(articlesChanged, { ids: [articleId] });
    return { id: articleId, read: true };
  },
});
```

When someone chooses **Mark as read**, `resolvedFrom: "resource"` fills in `articleId` from the selected row. Prompt Studio checks for a matching metadata value first. This example has no `articleId` in its metadata, so the name `articleId` picks up the ID of the `article` resource. On the command line, pass `--article-id`.

## 3. Declare the views

The example has two tables. The second one becomes the panel.

Create `src/views.ts` to define both tables and the page that opens the reading list.

```ts file=src/views.ts
import { defineNavigationItem, definePage, defineView, workbenchModes } from "@pstdio/sdk/extensions";
import { articleResource, articlesChanged, readArticles } from "./articles";

export const articleTable = defineView({
  id: "articles",
  title: "Reading list",
  body: {
    kind: "dataTable",
    refreshEvents: [articlesChanged],
    columns: [
      { id: "title", label: "Title" },
      { id: "url", label: "URL" },
      { id: "read", label: "Read", type: "boolean" },
    ],
    async query(ctx) {
      const articles = await readArticles(ctx.storage);
      return {
        rows: articles.map((article) => ({
          id: article.id,
          values: { title: article.title, url: article.url, read: article.read },
          resource: articleResource(article, ctx),
        })),
      };
    },
  },
});

export const siteTable = defineView({
  id: "sites",
  title: "Sites",
  icon: "globe",
  body: {
    kind: "dataTable",
    refreshEvents: [articlesChanged],
    columns: [
      { id: "site", label: "Site" },
      { id: "count", label: "Articles", type: "number" },
    ],
    async query(ctx) {
      const counts = new Map<string, number>();
      for (const { url } of await readArticles(ctx.storage)) {
        const site = new URL(url).hostname;
        counts.set(site, (counts.get(site) ?? 0) + 1);
      }
      return { rows: [...counts].map(([site, count]) => ({ id: site, values: { site, count } })) };
    },
  },
});

export const readingPage = definePage({
  id: "reading-list",
  title: "Reading list",
  path: "reading-list",
  icon: "book-open",
  mode: workbenchModes.project,
  main: { kind: "view", view: articleTable.ref, cardinality: "one" },
  slots: [],
});

export const readingNavigation = defineNavigationItem({
  id: "reading-list",
  label: "Reading list",
  icon: "book-open",
  owner: workbenchModes.project,
  action: { kind: "page", page: readingPage.ref },
});
```

Each row in `articleTable` has a `resource`. Without it, Prompt Studio does not know that the row is an article, and the row gets no actions.

## 4. Compose the page

The template grows in five small steps. Read them first, then copy the complete file at the end. The pictures use sample articles.

### Add a button

The smallest template adds one button above the table:

```tsx
export const readingList = renderView(articleTable, (body) => (
  <>
    <Action subject="view" variant="primary" command={addArticle.ref} icon="plus" />
    {body}
  </>
));
```

`body` is the table. Include it exactly once. `subject="view"` means the action belongs to the whole view, not to one row. The button's label is the command's title, and it opens a form for the command's parameters.

![Add article button in its own row above the reading list table.](../../images/compose-a-view-one-button.png)

### Share one row with the filters

Now the button has a row of its own, and search and filters sit in a second row. Bring them together:

```tsx
<Filters />
<Spacer />
<Action subject="view" variant="primary" command={addArticle.ref} icon="plus" />
{body}
```

`Filters` moves search, filters and display settings into the row. `Spacer` pushes everything after it to the right.

![Search, filter and display buttons on the left of the row, Add article on the right.](../../images/compose-a-view-toolbar.png)

### Add an action to each article

Use the resource kind as the subject:

```tsx
<Action
  subject={articleKind.ref}
  command={markRead.ref}
  icon="check"
  when={{ metadata: { read: false } }}
/>
```

The command appears in the menu of every article. `when` compares the article's `metadata`, so **Mark as read** shows only for unread articles.

The action belongs to the article, not to this table. Other views in your extension that show articles get it too, so declare it once.

![Menu on the Bun SQLite row with the Mark as read action.](../../images/compose-a-view-row-action.png)

### Put a panel beside the table

```tsx
<Panel
  id="sites"
  view={siteTable.ref}
  side="right"
  defaultOpen
  size={{ defaultPx: 260, minPx: 180 }}
/>
```

`Panel` shows another view beside the body and adds a button to open and close it. `defaultOpen` opens it the first time. People can close it and change its width, and Prompt Studio remembers their choice.

![Sites table open in a panel to the right of the reading list, with its highlighted button in the row above.](../../images/compose-a-view-panel.png)

### Follow the data

```tsx
<Live refreshEvents={[articlesChanged]}>
  {async (ctx) => {
    const next = (await readArticles(ctx.storage)).find((article) => !article.read);
    if (!next) return null;
    return (
      <Section id="next">
        <NavigationAction
          id="open-next"
          label={`Read next: ${next.title}`}
          icon="arrow-up-right"
          action={{ kind: "href", href: next.url }}
        />
      </Section>
    );
  }}
</Live>
```

`Live` runs again when an event in `refreshEvents` arrives. Use it for content that depends on your data. It returns `Section` elements with `NavigationAction` elements inside. Returning `null` shows nothing.

![Read next link with the title of the first unread article, beside Add article.](../../images/compose-a-view-live.png)

### The complete file

Create `src/presentation.tsx` with all five parts.

```tsx file=src/presentation.tsx
import {
  Action,
  Filters,
  Live,
  NavigationAction,
  Panel,
  renderView,
  Section,
  Spacer,
} from "@pstdio/sdk/extensions/components";
import { articleKind, articlesChanged, readArticles } from "./articles";
import { addArticle, markRead } from "./commands";
import { articleTable, siteTable } from "./views";

export const readingList = renderView(articleTable, (body) => (
  <>
    <Filters />
    <Spacer />
    <Live refreshEvents={[articlesChanged]}>
      {async (ctx) => {
        const next = (await readArticles(ctx.storage)).find((article) => !article.read);
        if (!next) return null;
        return (
          <Section id="next">
            <NavigationAction
              id="open-next"
              label={`Read next: ${next.title}`}
              icon="arrow-up-right"
              action={{ kind: "href", href: next.url }}
            />
          </Section>
        );
      }}
    </Live>
    <Action subject="view" variant="primary" command={addArticle.ref} icon="plus" />
    <Action subject={articleKind.ref} command={markRead.ref} icon="check" when={{ metadata: { read: false } }} />
    <Panel id="sites" view={siteTable.ref} side="right" defaultOpen size={{ defaultPx: 260, minPx: 180 }} />
    {body}
  </>
));
```

Put controls and panels before `{body}`. Elements after it go below the body, so a panel's button moves to a bar at the bottom.

Create `extension.ts` in `~/reading-list` to register the composed view. Use `readingList` in `views` instead of `articleTable`. The page still points to `articleTable.ref`, because composing a view keeps its ID.

```ts file=extension.ts
import { defineExtension } from "@pstdio/sdk/extensions";
import { articleKind } from "./src/articles";
import { addArticle, markRead } from "./src/commands";
import { readingList } from "./src/presentation";
import { readingNavigation, readingPage, siteTable } from "./src/views";

export default defineExtension({
  storage: { kinds: { article: { upgrade: { kv: true }, text: ["/title", "/url"] } } },
  resourceKinds: [articleKind],
  commands: [addArticle, markRead],
  views: [readingList, siteTable],
  pages: [readingPage],
  navigationItems: [readingNavigation],
});
```

## 5. Check and install it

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

A template looks like a React component, but Prompt Studio reads it once and keeps only the resulting layout. That explains most surprises:

- Hooks such as `useState` do not work in a template. Use `Live` for changing data, or a React view for interaction.
- HTML elements such as `<div>` are refused. The error names the element and lists what is allowed.
- Your own wrapper components are not rendered. Call them as functions: `{articleActions()}`, not `<ArticleActions />`.
- A view can have one `Live`. Put several `Section` elements inside it.
- An `Action` can use resource kinds from your own extension, and Prompt Studio's sessions and workspaces. For projects and other extensions' resources, keep `menus` on the command.

Hiding an action is not a permission check. People and agents can still run the command with `pst`, so check permissions in the command itself.

To use the same frame on several pages, write a function that takes a view and returns `renderView(view, ...)`. [Extension Lab's Observatory](../../../.pstdio/extensions/extension-lab/src/observatory/content.tsx) wraps a board, a table and a React view with one function.

## Move an older extension

Before API 0.7.0, commands and resource kinds listed the menus where they appeared, and side panels were separate declarations. That still works, but it is deprecated.

Before, one button and one panel needed three declarations in different places:

```ts
const article = defineResourceKind({
  id: "article",
  menuSlots: [{ id: "row", placement: "context-menu", access: "owner" }],
});

const markRead = defineCommand({
  id: "mark-read",
  title: "Mark as read",
  menus: [{ slot: resourceMenuSlotRef(article.ref, "row"), icon: "check" }],
  run: markArticleRead,
});

export default defineExtension({
  resourceKinds: [article],
  commands: [markRead],
  views: [articleTable, siteTable],
  viewMenus: [defineViewMenu({ id: "sites", owner: articleTable.ref, view: siteTable.ref, side: "right" })],
});
```

After, the command and the resource kind only describe themselves, and the view holds the layout:

```tsx
const article = defineResourceKind({ id: "article" });
const markRead = defineCommand({ id: "mark-read", title: "Mark as read", run: markArticleRead });

const readingList = renderView(articleTable, (body) => (
  <>
    <Action subject={article.ref} command={markRead.ref} icon="check" />
    <Panel id="sites" view={siteTable.ref} side="right" />
    {body}
  </>
));

export default defineExtension({
  resourceKinds: [article],
  commands: [markRead],
  views: [readingList, siteTable],
});
```

Move one view at a time:

1. Change `engines.pstdio` to `^0.7.0`, and update `@pstdio/sdk` to a version with API 0.7.0. Add `react` and the `jsx` setting if you do not have them.
2. Wrap the view in `renderView`. Keep its ID, so saved views and links keep working.
3. Replace each `viewMenus` entry of that view with a `Panel`.
4. Replace each `menus` entry with an `Action`, and move its `when` along.
5. Remove the old entry in the same change, so each control is declared in one place.
6. Remove a `menuSlots` entry when nothing uses it. Keep a public slot while other extensions add commands to it.

Keep `menus` for commands on projects or on another extension's resources. `Action` does not accept those.

## Next steps

- Look up every element and property in [Compose actions and panels](../../references/extensions/0036-composed-views.md#compose-actions-and-panels).
- Show comments under a document with [`Activity`](../../references/extensions/0036-composed-views.md#activity-under-a-document).
- See more layouts in the [workbench cookbook](0002-workbench-cookbook.md).

*Updated at: 2026-12-27*
