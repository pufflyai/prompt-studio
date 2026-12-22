# Write an extension

For session tools, [native chat](../../references/extensions/0028-native-chat.md)
provides the shared conversation and composer through serializable bindings.

Build a Bookmarks tool with a native table, saved filters, and matching `pst` commands, then install it in a project.

The finished tool saves links, marks them read, filters unread links, and deletes links. People use it from a table in the workbench. Agents use the same commands through `pst`. Each project keeps its own bookmarks.

The annotated files come from the [Bookmarks example](../../../infra/local/extensions/bookmarks/extension.ts). The documentation checks compare each file with the example.

## Versions this guide uses

This example targets the **unreleased SQLite pilot** with extension API 0.7.0. Use Bun 1.4.4 and build the CLI and SDK from the same checkout. The released app uses a different storage API. See [Release differences](#release-differences).

## Before you start

Use a new shell in the root of the pilot checkout. The following commands build the CLI, put it on the path as `pst` for this shell and give it a disposable home. The example runs without default extensions. Keep the same shell for the rest of the guide.

```sh
bun --version
bun install --frozen-lockfile
bun run --cwd packages/sdk build
bun run --cwd scripts build:host
export PSTDIO_SOURCE="$PWD"
export PSTDIO_HOME="$(mktemp -d)"
export PSTDIO_EXPERIMENTAL_SQLITE=1
export PSTDIO_DEFAULT_EXTENSIONS='[]'
pst() { "$PSTDIO_SOURCE/dist/pstdio" "$@"; }
pst --version
```

These shell commands target macOS and Linux. Keep existing projects and your regular home separate from the [pilot](../../../packages/pst-db/README.md). Use two new folders for this tutorial.

| Folder | What it holds |
| --- | --- |
| `~/bookmarks` | The extension source. You edit files here. |
| `~/my-tools` | A linked project. You install and use the extension here. |

## 1. Create a linked project

A linked project is a folder that Prompt Studio knows about. You install extensions from inside one.

```sh
mkdir -p ~/my-tools
cd ~/my-tools
pst projects create
```

The command opens the folder as a project and writes its link to `.pstdio/config.json`.

If you already have a project, you can use its folder instead of `~/my-tools`. See [Open a project](../getting-started/0002-open-a-project.md) for the dashboard steps.

## 2. Create the package

Create the extension folder outside the project:

```sh
mkdir -p ~/bookmarks/src
cd ~/bookmarks
```

Create `package.json`:

```json file=package.json
{
  "name": "bookmarks",
  "version": "0.1.0",
  "displayName": "Bookmarks",
  "description": "Save links for a project and mark them read.",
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
    "@pstdio/sdk": "0.43.1"
  },
  "devDependencies": {
    "@types/bun": "1.4.4",
    "typescript": "6.0.2"
  },
  "icon": "Bookmark"
}
```

- `publisher` and `name` form the extension ID, here `acme.bookmarks`. You can use your own publisher name; then also change `extensionId` in `src/bookmarks.ts` in step 3. Each part starts with a lowercase letter and contains only lowercase letters, numbers, and dashes.
- `main` is the entry file.
- `icon` names the icon shown in Extensions.
- `engines.pstdio` selects compatible host API versions. The range `^0.7.0` accepts releases in the 0.7 series.
- The example retains its published SDK pin until the new SDK ships. The pinned release lacks the pilot APIs. Replace it with the packaged SDK below before installing dependencies.

Create `tsconfig.json`, so the type checker knows the files and Bun's types:

```json file=tsconfig.json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "lib": ["ES2022", "DOM"],
    "strict": true,
    "skipLibCheck": true,
    "noEmit": true,
    "types": ["bun"]
  },
  "include": ["*.ts", "src/**/*.ts"]
}
```

Pack the candidate SDK inside the example folder. The installed extension will have its own dependencies even when the checkout is closed.

```sh
(cd "$PSTDIO_SOURCE/packages/sdk/.publish" && bun pm pack --filename "$HOME/bookmarks/sdk.tgz")
bun -e 'const p=await Bun.file("package.json").json();p.dependencies["@pstdio/sdk"]="file:./sdk.tgz";await Bun.write("package.json",JSON.stringify(p,null,2))'
bun install --ignore-scripts
bun -e 'console.log((await import("@pstdio/sdk/extensions")).EXTENSION_API_VERSION)'
```

The last command should print `0.7.0`.

## 3. Store bookmarks

Create `src/bookmarks.ts`. It holds the bookmark type, the change event, and access to saved bookmarks:

```ts file=src/bookmarks.ts
import { projectCollectionItemId } from "@pstdio/sdk/data";
import { type ExtensionStorageApi, eventRef } from "@pstdio/sdk/extensions";

export type Bookmark = { id: string; title: string; url: string; read: boolean };

// The extension ID is "<publisher>.<name>" from package.json.
export const bookmarksChanged = eventRef<{ ids: string[] }>({ extensionId: "acme.bookmarks", id: "changed" });

const kind = "bookmarks";
// Keep the address of bookmarks created by older releases.
const address = (storage: ExtensionStorageApi, id: string) =>
  projectCollectionItemId(storage.records.projectId, kind, id);

export async function saveBookmark(storage: ExtensionStorageApi, bookmark: Bookmark) {
  const id = address(storage, bookmark.id);
  const result = await storage.records.commit({
    operationId: crypto.randomUUID(),
    localGuards: [{ id, at: null }],
    edits: [{ kind, id, replace: { value: bookmark } }],
  });
  if (result.state === "refused") throw new Error("Could not save this bookmark.");
}

export async function allBookmarks(storage: ExtensionStorageApi) {
  const bookmarks: Bookmark[] = [];
  let after: string | undefined;
  do {
    const page = await storage.records.query({ kind, limit: 100, after });
    for (const row of page.rows) bookmarks.push(row.value.value as Bookmark);
    after = page.next ?? undefined;
  } while (after);
  return bookmarks;
}

export async function setRead(storage: ExtensionStorageApi, id: string, action: boolean | "toggle") {
  const row = await storage.records.get(address(storage, id));
  if (row?.kind !== kind) throw new Error(`Bookmark not found: ${id}`);
  const bookmark = row.value.value as Bookmark;
  const read = action === "toggle" ? !bookmark.read : action;
  const result = await storage.records.commit({
    operationId: crypto.randomUUID(),
    observed: row.at,
    conditional: true,
    edits: [{ kind, id: row.id, set: { "/value/read": read } }],
  });
  if (result.state === "refused") throw new Error("This bookmark changed. Refresh and try again.");
  return { ...bookmark, read };
}

export async function removeBookmarks(storage: ExtensionStorageApi, ids: string[]) {
  const keys = [...new Set(ids)].map((id) => address(storage, id));
  for (let start = 0; start < keys.length; start += 100) {
    const rows = await storage.records.getMany(keys.slice(start, start + 100));
    const edits = rows.flatMap((row) => (row?.kind === kind ? [{ kind, id: row.id, delete: true as const }] : []));
    if (!edits.length) continue;
    const result = await storage.records.commit({ operationId: crypto.randomUUID(), edits });
    if (result.state === "refused") throw new Error("Refresh the bookmark list and try again.");
  }
}
```

- `ctx.storage` is storage that Prompt Studio keeps for this extension in the current project. Another project gets its own empty storage.
- `records.query` returns a page of records. Pass its `next` cursor as `after` until the last page.
- `records.commit` saves edits together. The read toggle uses the position returned by `get` so a stale edit cannot bring back a deleted bookmark.
- The extension declares the title and URL as text fields. See [file storage and record addresses](../../references/sdk/0004-storage.md).

- `bookmarksChanged` is the event that tells open views to read the bookmarks again. Its `extensionId` must equal `<publisher>.<name>` from `package.json`.

## 4. Add commands

Create `src/commands.ts`. Each command is one operation that the workbench and `pst` share:

```ts file=src/commands.ts
import { defineCommand, params } from "@pstdio/sdk/extensions";
import { allBookmarks, type Bookmark, bookmarksChanged, removeBookmarks, saveBookmark, setRead } from "./bookmarks";

export const bookmarkParams = {
  title: params.text({ label: "Title", required: true }),
  url: params.text({ label: "URL", required: true }),
};

export const addBookmark = defineCommand({
  id: "add",
  title: "Add bookmark",
  description: "Save a title and URL in this project's bookmarks.",
  cli: true,
  palette: [{ label: "Add bookmark" }],
  params: bookmarkParams,
  async run(ctx, { title, url }) {
    const bookmark: Bookmark = { id: crypto.randomUUID(), title, url, read: false };
    // Save first, then announce the change, so a refreshing view reads the new data.
    await saveBookmark(ctx.storage, bookmark);
    await ctx.events.emit(bookmarksChanged, { ids: [bookmark.id] });
    return bookmark;
  },
});

export const listBookmarks = defineCommand({
  id: "list",
  title: "List bookmarks",
  description: "Read this project's bookmarks. Use --unread to hide bookmarks you have read.",
  cli: true,
  params: {
    unread: params.boolean({ label: "Only unread" }),
  },
  async run(ctx, { unread }) {
    const bookmarks = await allBookmarks(ctx.storage);
    return unread ? bookmarks.filter((bookmark) => !bookmark.read) : bookmarks;
  },
});

export const toggleRead = defineCommand({
  id: "toggle-read",
  title: "Toggle read",
  description: "Mark a bookmark read, or unread if it was read.",
  cli: true,
  params: {
    // A table row action sends the clicked row's ID as rowId.
    rowId: params.text({ label: "Bookmark ID", required: true }),
  },
  async run(ctx, { rowId }) {
    const updated = await setRead(ctx.storage, rowId, "toggle");
    await ctx.events.emit(bookmarksChanged, { ids: [rowId] });
    return updated;
  },
});

export const deleteBookmarks = defineCommand({
  id: "delete",
  title: "Delete bookmarks",
  description: "Delete one or more bookmarks by ID.",
  cli: true,
  params: {
    // A table selection action sends the selected rows' IDs as rowIds.
    rowIds: params.list({ label: "Bookmark IDs", required: true }),
  },
  async run(ctx, { rowIds }) {
    await removeBookmarks(ctx.storage, rowIds);
    await ctx.events.emit(bookmarksChanged, { ids: rowIds });
    return { deleted: rowIds };
  },
});
```

- `cli: true` adds the command to `pst`, as `pst acme.bookmarks <id>`. You do not write a separate command-line program.
- `params` declares typed inputs. The dashboard builds forms from them, and `pst` turns them into flags. Names become kebab-case flags: `rowId` becomes `--row-id`. A boolean such as `unread` is `--unread`. A list such as `rowIds` repeats its flag.
- `palette` adds **Add bookmark** to the command palette.
- Each command saves its change first and emits `bookmarksChanged` after. If the event came first, a view could refresh before the new data is saved.
- `allBookmarks` returns the values across all pages. The bookmark ID identifies the same row in the table and on the command line.
- Return the saved state, such as the new bookmark with its ID. A caller can then use the ID in the next command.

## 5. Add the table

Create `src/view.ts`. It shows the bookmarks in a native table and adds a sidebar entry:

```ts file=src/view.ts
import { defineNavigationItem, definePage, defineView, workbenchModes } from "@pstdio/sdk/extensions";
import { allBookmarks, bookmarksChanged, setRead } from "./bookmarks";
import { addBookmark, bookmarkParams, deleteBookmarks, toggleRead } from "./commands";

export const bookmarkTable = defineView({
  id: "bookmark-table",
  title: "Bookmarks",
  body: {
    kind: "dataTable",
    refreshEvents: [bookmarksChanged],
    columns: [
      { id: "title", label: "Title" },
      { id: "url", label: "URL" },
      { id: "read", label: "Read", type: "boolean" },
    ],
    views: { kind: "view" },
    defaultViews: [
      { id: "all", title: "All" },
      {
        id: "unread",
        title: "Unread",
        filter: { conjunction: "and", rules: [{ attributeId: "read", condition: "is", value: false }] },
      },
    ],
    defaultActiveViewId: "all",
    toolbarActions: [
      {
        id: "add",
        label: "Add bookmark",
        icon: "plus",
        presentation: "primary",
        command: addBookmark.ref,
        input: bookmarkParams,
        submitLabel: "Save",
      },
    ],
    rowActions: [{ id: "toggle-read", label: "Toggle read", icon: "check", command: toggleRead.ref }],
    selectionMode: "multiple",
    selectionActions: [
      { id: "delete", label: "Delete", icon: "trash-2", destructive: true, command: deleteBookmarks.ref },
    ],
    // Activating a row passes the whole row, not a rowId.
    async onRowActivate(ctx, { row }) {
      await setRead(ctx.storage, row.id, true);
      await ctx.events.emit(bookmarksChanged, { ids: [row.id] });
    },
    async query(ctx) {
      const bookmarks = await allBookmarks(ctx.storage);
      return {
        rows: bookmarks.map(({ id, title, url, read }) => ({ id, values: { title, url, read } })),
      };
    },
  },
});

export const bookmarksPage = definePage({
  id: "bookmarks",
  title: "Bookmarks",
  path: "bookmarks",
  icon: "bookmark",
  mode: workbenchModes.project,
  main: { kind: "view", view: bookmarkTable.ref, cardinality: "one" },
  slots: [],
});

export const bookmarksNavigation = defineNavigationItem({
  id: "bookmarks",
  label: "Bookmarks",
  icon: "bookmark",
  owner: workbenchModes.project,
  action: { kind: "page", page: bookmarksPage.ref },
});
```

- `query` reads the bookmarks and returns one row for each. The table applies filters and sorting to the rows you return.
- `refreshEvents` runs `query` again after `bookmarksChanged`. A change made through `pst` appears in an open table without a reload.
- `defaultViews` creates the **All** and **Unread** tabs. **Unread** filters on the `read` column, which `type: "boolean"` marks as true or false. The tabs are saved with the project the first time the table opens, and people can change them later.
- The toolbar action runs the `add` command. Its `input` opens a form with the same fields as `pst acme.bookmarks add`.
- The page gives the table its own address in the project. The navigation item adds **Bookmarks** to the project sidebar.

Each kind of table action passes different inputs:

| Table action | What it receives |
| --- | --- |
| `rowActions` | `rowId`: the ID of the row whose menu was used |
| `selectionActions` | `rowIds`: the IDs of all selected rows |
| `onRowActivate` | `row`: the whole row, with `row.id` and `row.values` |

Row and selection actions run a command, so name its parameters `rowId` and `rowIds` to receive these values. `onRowActivate` is a callback in the view, not a command, so it reads `row.id`.

Create `extension.ts`. It lists everything the extension adds:

```ts file=extension.ts
import { defineExtension, savedViewsKind } from "@pstdio/sdk/extensions";
import { addBookmark, deleteBookmarks, listBookmarks, toggleRead } from "./src/commands";
import { bookmarksNavigation, bookmarksPage, bookmarkTable } from "./src/view";

export default defineExtension({
  storage: { kinds: { bookmarks: { text: ["/value/title", "/value/url"] }, view: savedViewsKind } },
  commands: [addBookmark, listBookmarks, toggleRead, deleteBookmarks],
  views: [bookmarkTable],
  pages: [bookmarksPage],
  navigationItems: [bookmarksNavigation],
});
```

Check the types:

```sh
bun run lint
```

It prints `$ bun check` and a result. A type error names the file and line.

## 6. Install it in the project

Install from the project folder, and give the source folder's full path:

```sh
cd ~/my-tools
pst extensions add ~/bookmarks
```

Look for the installed extension in the output.

```txt
Installed extension:
  Id: acme.bookmarks
  Name: bookmarks
  Version: 0.1.0
  Source: <PSTDIO_HOME>/extensions/bookmarks
  Project: enabled for <project-id>
```

`pst` copies the source into Prompt Studio's extension folder, installs its dependencies, checks it, and turns it on for this project. The copy at the `Source:` path, under `<PSTDIO_HOME>/extensions/`, is not your source. Edit `~/bookmarks`, then install again.

If something goes wrong:

- An error that tells you to run `pst extensions add` inside a linked project: you ran it outside `~/my-tools`. Run `cd ~/my-tools` first, or create the project in step 1.
- `An extension is already installed at ...`: you installed it before. Add `--force` to replace the installed copy with your current source. Saved bookmarks are kept.
- A check error names the extension, the contribution, and the field. Fix the source, then install again with `--force`.

While you edit the extension, run the watcher from the project folder instead of reinstalling by hand:

```sh
pst extensions dev ~/bookmarks
```

It checks and reloads the extension each time you save a file. Stop it with Ctrl+C.

## 7. Use it from the command line

Run these commands in `~/my-tools`:

```sh
pst acme.bookmarks --help
pst acme.bookmarks add --title "Prompt Studio" --url https://prompt.studio
pst acme.bookmarks list
```

`--help` lists `add`, `delete`, `list`, and `toggle-read`. `add` prints the new bookmark as JSON, with `"read":false` and its `id`. `list` prints an array that contains it.

Use the ID from `add` with the other commands. Replace `<id>` with that value:

```sh
pst acme.bookmarks toggle-read --row-id <id>
pst acme.bookmarks list --unread
pst acme.bookmarks add --title "Extension docs" --url https://prompt.studio/docs/
```

`toggle-read` prints the bookmark with `"read":true`. `list --unread` no longer shows it.

- A missing flag fails before the command runs, for example `Missing required option: --url`.
- A failed command prints the error and exits with code 1. Toggling a deleted bookmark prints `error: Bookmark not found: <id>`.
- `Unknown arguments: acme.bookmarks` means `pst` does not see the extension in this folder. Run the command in `~/my-tools`, or run `pst extensions add ~/bookmarks --force` there.

Add `--json` to print the full response, which agents and scripts can check. Read `outcome.value` only when `outcome.ok` is true. See [Make actions CLI-ready](0007-cli-ready-actions.md).

## 8. Use it in the workbench

Open the dashboard. Run `pst` in `~/my-tools` from the pilot shell, then choose **my-tools**. Choose **Bookmarks** in the sidebar.

The table shows the bookmarks you added from the command line. Then try each action:

1. Choose **Add bookmark**, fill in **Title** and **URL**, and choose **Save**. The new row appears.
2. Open a row's **Row actions** menu at the end of the row and choose **Toggle read**. Its **Read** cell changes.
3. Choose the **Unread** tab. Only unread bookmarks remain. Choose **All** to see every bookmark.
4. Double-click an unread row. It is marked read.
5. Select one or more rows with their checkboxes and choose **Delete**. The rows disappear.

Run `pst acme.bookmarks list` again. It shows the changes you made in the table. With the table open, run `pst acme.bookmarks add --title "From the terminal" --url https://example.com`. The row appears without a reload.

If **Bookmarks** is missing from the sidebar, the extension is not on in this project. Run `pst extensions add ~/bookmarks --force` in `~/my-tools`, then reload the page.

## 9. Check persistence and project separation

Reload the page. The bookmarks are still there, because they are saved in the project, not in the page.

Restart Prompt Studio and read them again:

```sh
pst close
pst acme.bookmarks list
```

The next command starts Prompt Studio again and prints the same bookmarks.

Create a second project and look at its bookmarks:

```sh
mkdir -p ~/other-tools
cd ~/other-tools
pst projects create
```

Open **Extensions** in **other-tools** and enable **Bookmarks**. The pilot starts with an empty default extension list. Run `pst acme.bookmarks list` in `~/other-tools`. It should print `[]`. Return to `~/my-tools` and check that the original bookmarks are still there.

## 10. Check the extension

Check the source without installing it:

```sh
pst extensions check ~/bookmarks
```

It prints `Errors: 0` and lists the four commands with their CLI paths. If it reports `extension_import_failed` with `Could not resolve: "@pstdio/sdk/extensions"`, run `bun install` in `~/bookmarks` first. It reports invalid IDs, missing references, unknown icons, and features your Prompt Studio does not support. Run `pst extensions check` without a path to check every installed extension.

Exercise the installed commands through the CLI and workbench. Demo extensions do not carry their own automated suites; production extension tests should cover supported user behavior through public APIs.

[Smoke checks](0006-smoke-checks.md) explains `pst extensions test`, which opens your pages in a real browser and reports errors.

## Release differences

The 0.43.1 version of the tutorial used `storage.collection`. API 0.7.0 uses `storage.records` and explicit record kinds. The example preserves the old project and collection addresses for the importer. The pilot only opens new homes. See [App, SDK, and extension API versions](../../references/extensions/0014-api-versioning.md#app-sdk-and-extension-api-versions).

When your Prompt Studio updates, run `pst extensions check`. If it reports `extension_manifest_unsupported_api_version`, follow the repair it prints.

## Next steps

- Let an agent build the next tool. Prompt Studio Skills, installed in every new project, includes a skill for writing extensions. Run `pst agents setup <agent-id>` in your project, then describe the tool you want.
- Add inspectors, editors, and custom modes with the [Workbench cookbook](0002-workbench-cookbook.md).
- React to commands and events with the [Automation cookbook](0003-automation.md).
- Build a custom page with a webview. See [Webviews and storage](../../references/extensions/0005-webview-and-storage-api.md).
- Look up every contribution in the [extension API reference](../../references/extensions/0001-api.md) and the [manifest rules](../../references/extensions/0002-manifest-and-installation.md).

## Numbered resources

For tools with numbers such as PS-12 or RP-4, declare a resource kind prefix and use
core's resource allocation API. Store the resource UUID and read its current number
from core. Extensions do not keep their own copy or repair numbers after offline
merges. The [resource numbers reference](../../references/sdk/0002-resources.md#resource-numbers)
describes allocation, current identities, aliases, and change events available on
`main` for the release after 0.44.0. The Bookmarks example does not need numbers.

## Project Home on main

The default `pstdio.home` extension owns the project home presentation. It uses public session/workspace queries, webview commands and navigation. Prompt Studio directly configures its ordinary Home page as the project default. If Home is disabled or uninstalled, the dashboard uses its existing empty-panel UI. See [dashboard commands and session ordering](../../references/extensions/0004-contribution-api.md#dashboard-commands-and-session-ordering-api-031-on-main).

*Updated at: 2026-12-15*
