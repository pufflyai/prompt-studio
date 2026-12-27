# Write an extension

Build a Bookmarks tool with a native table, saved filters, and matching `pst` commands, then install it in a project.

The finished tool saves links, marks them read, filters unread links, and deletes links. People use it from a table in the workbench. Agents use the same commands through `pst`. Each project keeps its own bookmarks.

Every code block on this page is a complete file from the [maintained Bookmarks example](../../../infra/local/extensions/bookmarks/extension.ts). Prompt Studio's checks compare these blocks with that example, and its source uses the SDK version below.

## Versions this guide uses

| Part | Version | How to check |
| --- | --- | --- |
| Prompt Studio (`pst`) | 0.53.0 | `pst --version` |
| Extension API | 0.6.7 | `pst extensions check <folder>` prints `This pst: extension API 0.6.7` |
| `@pstdio/sdk` | 0.53.0 | The `package.json` below pins it |

The extension API is the contract between your extension and Prompt Studio. It has its own version, separate from the app and the SDK package. See [App, SDK, and extension API versions](../../references/extensions/0014-api-versioning.md#app-sdk-and-extension-api-versions).

These steps are tested with exactly these versions. If `pst --version` prints another version, find its extension API in [Versions in current releases](../../references/extensions/0014-api-versioning.md#versions-in-current-releases). Then use the SDK with the same number as your `pst`, and declare the matching API version in `package.json`.

If you followed the earlier tutorial, keep your saved links. The first time you open the table or run a command in each project, the extension moves the old bookmarks into records and keeps their IDs and read status.

## Before you start

You need:

- **Bun 1.4.4 or newer.** The steps use it to install packages, check types, and run tests. If you only have the desktop app, write `BUN_BE_BUN=1 pst` instead of `bun`. For example, `bun install` becomes `BUN_BE_BUN=1 pst install`.
- **The `pst` command.** The desktop app includes it. Without the app, run `bun add --global pstdio@0.53.0`. That package starts `pst` through Node.js, so Node.js must also be on your `PATH`. See [Install Prompt Studio](../getting-started/0001-install.md).

Check them:

```sh
bun --version
pst --version
```

Each command prints a version number. If `pst` prints `env: node: No such file or directory`, install Node.js or use the desktop app's `pst`.

PSX packages and local folder installs work without Git. Git workspaces and GitHub installs require Git on the host. Your project folder does not need to be a Git repository.

This guide uses two folders. Keep them separate:

| Folder | What it holds |
| --- | --- |
| `~/bookmarks` | The extension source. You edit files here. |
| `~/my-tools` | A linked project. You install and use the extension here. |

On Windows, use full paths such as `C:\Users\you\bookmarks` wherever this page writes `~/`.

## 1. Create a linked project

A linked project is a folder that Prompt Studio knows about. You install extensions from inside one.

```sh
mkdir -p ~/my-tools
cd ~/my-tools
pst projects create
```

It prints `Opened project "my-tools" (<project-id>) at <path>`. The folder now has `.pstdio/config.json`, which links it to the project. The first project also downloads the default extensions, so it can take a little longer.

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
    "pstdio": "^0.6.7 || ^0.7.0"
  },
  "scripts": {
    "lint": "bun check"
  },
  "dependencies": {
    "@pstdio/sdk": "0.53.0"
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
- `engines.pstdio` lists the extension API versions this extension works with. `^0.6.7` accepts 0.6.7 and later 0.6 releases. `^0.7.0` accepts the next breaking API release, which this example is also checked against. Claim a version only after you run the extension on it.
- `@pstdio/sdk` is pinned to the SDK release that matches your Prompt Studio version.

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

Install the packages and print the API version of the installed SDK:

```sh
bun install
bun -e 'console.log((await import("@pstdio/sdk/extensions")).EXTENSION_API_VERSION)'
```

The second command prints `0.6.7`. If it prints another version, the SDK does not match the Prompt Studio in the table above.

## 3. Store bookmarks

Create `src/bookmarks.ts`. It holds the bookmark type, the change event, and access to saved bookmarks:

```ts file=src/bookmarks.ts
import { type ExtensionStorageApi, eventRef } from "@pstdio/sdk/extensions";

export type Bookmark = { id: string; title: string; url: string; read: boolean };

// The extension ID is "<publisher>.<name>" from package.json.
export const bookmarksChanged = eventRef<{ ids: string[] }>({ extensionId: "acme.bookmarks", id: "changed" });

const keyPrefix = "bookmark:";

async function bookmarkRecords(storage: ExtensionStorageApi) {
  await storage.migrate(1, async (_, migration) => {
    await migration.moveCollection("bookmarks", { keyPrefix });
  });
  return storage.records;
}

export async function readBookmarks(storage: ExtensionStorageApi) {
  const records = await bookmarkRecords(storage);
  const bookmarks: Bookmark[] = [];
  for (const record of await records.list()) {
    const bookmark = record.value as Bookmark;
    if (bookmark?.id && record.recordId === records.id(keyPrefix + bookmark.id)) bookmarks.push(bookmark);
  }
  return bookmarks;
}

export async function createBookmark(storage: ExtensionStorageApi, input: { title: string; url: string }) {
  const records = await bookmarkRecords(storage);
  const bookmark: Bookmark = { id: storage.ids.create(), ...input, read: false };
  await records.commit({
    operationId: storage.ids.create(),
    edits: [{ recordId: records.id(keyPrefix + bookmark.id), replace: bookmark }],
  });
  return bookmark;
}

// Without a value for read, this switches between read and unread.
export async function setRead(storage: ExtensionStorageApi, id: string, read?: boolean) {
  const records = await bookmarkRecords(storage);
  const recordId = records.id(keyPrefix + id);
  const record = await records.read(recordId);
  if (!record.exists || record.deleted) throw new Error(`Bookmark not found: ${id}`);
  const bookmark = record.value as Bookmark;
  const updated = { ...bookmark, read: read ?? !bookmark.read };
  // The save is refused if someone changed or deleted the bookmark after this code read it.
  const saved = await records.commitIfCurrent({
    operationId: storage.ids.create(),
    edits: [{ recordId, set: { "/read": updated.read }, expectedRevision: record.revision }],
  });
  if (!saved) throw new Error("The bookmark changed at the same time. Try again.");
  return updated;
}

export async function removeBookmarks(storage: ExtensionStorageApi, ids: string[]) {
  // A save must change at least one record, and name each record once.
  if (ids.length === 0) return;
  const records = await bookmarkRecords(storage);
  await records.commit({
    operationId: storage.ids.create(),
    edits: [...new Set(ids)].map((id) => ({ recordId: records.id(keyPrefix + id), deleted: true })),
  });
}
```

- `ctx.storage` is storage that Prompt Studio keeps for this extension in the current project. Another project gets its own empty storage.
- `storage.migrate(1, ...)` runs the [collection migration](../../references/extensions/0018-data-migrations.md#move-a-collection-to-records) once per project. It moves each old bookmark to a key starting with `bookmark:`. New bookmarks use the same prefix.
- `records.id(key)` turns a key into a full record address. `records.list()` also returns bookkeeping records, so the loop keeps only entries whose address matches the bookmark ID.
- `records.commit` saves a group of edits together, or none of them. `replace` sets the whole value and `deleted: true` deletes it. Each save has its own `operationId`, so repeating the same save does not apply it twice.
- `records.commitIfCurrent` saves only if the record still has the revision you read. It returns `null` when another person or agent changed the record first. Use it when the new value depends on the old one.
- `set: { "/read": true }` changes one field and leaves the others alone.
- `bookmarksChanged` is the event that tells open views to read the bookmarks again. Its `extensionId` must equal `<publisher>.<name>` from `package.json`.

## 4. Add commands

Create `src/commands.ts`. Each command is one operation that the workbench and `pst` share:

```ts file=src/commands.ts
import { defineCommand, params } from "@pstdio/sdk/extensions";
import { bookmarksChanged, createBookmark, readBookmarks, removeBookmarks, setRead } from "./bookmarks";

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
    // Save first, then announce the change, so a refreshing view reads the new data.
    const bookmark = await createBookmark(ctx.storage, { title, url });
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
    const bookmarks = await readBookmarks(ctx.storage);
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
    const updated = await setRead(ctx.storage, rowId);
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
- Return the saved state, such as the new bookmark with its ID. A caller can then use the ID in the next command.

## 5. Add the table

Create `src/view.ts`. It shows the bookmarks in a native table and adds a sidebar entry:

```ts file=src/view.ts
import { defineNavigationItem, definePage, defineView, workbenchModes } from "@pstdio/sdk/extensions";
import { bookmarksChanged, readBookmarks, setRead } from "./bookmarks";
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
      const bookmarks = await readBookmarks(ctx.storage);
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
import { defineExtension } from "@pstdio/sdk/extensions";
import { addBookmark, deleteBookmarks, listBookmarks, toggleRead } from "./src/commands";
import { bookmarksNavigation, bookmarksPage, bookmarkTable } from "./src/view";

export default defineExtension({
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

The output starts with:

```txt
Installed extension:
  Id: acme.bookmarks
  Name: bookmarks
  Version: 0.1.0
  Source: <home>/.pstdio/extensions/bookmarks
  Project: enabled for <project-id>
```

`pst` copies the source into Prompt Studio's extension folder, installs its dependencies, checks it, and turns it on for this project. The copy at the `Source:` path, under `<home>/.pstdio/extensions/`, is not your source. Edit `~/bookmarks`, then install again.

If something goes wrong:

- `No linked project found`: you ran the command outside `~/my-tools`. Run `cd ~/my-tools` first, or create the project in step 1.
- `Review the change, then repeat with --force --expected-target <token>`: the extension is already installed. The output lists the projects that use it. Run the command again with the options it prints to replace the installed copy with your current source. Saved bookmarks are kept.
- A check error names the extension, the contribution, and the field. Fix the source, then install again.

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
- `Unknown arguments: acme.bookmarks` means the extension is not on for the project in this folder. Run the command in `~/my-tools`, or install the extension there as in step 6.

Add `--json` to print the full response, which agents and scripts can check. Read `outcome.value` only when `outcome.ok` is true. See [Make actions CLI-ready](0007-cli-ready-actions.md).

## 8. Use it in the workbench

Open the dashboard. Run `pst` in `~/my-tools`, or open the desktop app, then choose **my-tools**. Choose **Bookmarks** in the sidebar.

The table shows the bookmarks you added from the command line. Then try each action:

1. Choose **Add bookmark**, fill in **Title** and **URL**, and choose **Save**. The new row appears.
2. Open a row's **Row actions** menu at the end of the row and choose **Toggle read**. Its **Read** cell changes.
3. Choose the **Unread** tab. Only unread bookmarks remain. Choose **All** to see every bookmark.
4. Double-click an unread row. It is marked read.
5. Select one or more rows with their checkboxes and choose **Delete**. The rows disappear.

Run `pst acme.bookmarks list` again. It shows the changes you made in the table. With the table open, run `pst acme.bookmarks add --title "From the terminal" --url https://example.com`. The row appears without a reload.

If **Bookmarks** is missing from the sidebar, the extension is not on in this project. Turn it on in **Extensions**, then reload the page.

## 9. Check persistence and project separation

Reload the page. The bookmarks are still there, because they are saved in the project, not in the page.

Restart Prompt Studio and read them again:

```sh
pst close
pst acme.bookmarks list
```

`pst close` prints `Runtime stopped.` The next command starts Prompt Studio again and prints the same bookmarks.

Create a second project and look at its bookmarks:

```sh
mkdir -p ~/other-tools
cd ~/other-tools
pst projects create
```

Bookmarks is installed on your computer, but each project has its own list of extensions that are on. In the dashboard, switch to **other-tools** with the arrow next to the project name. Open **Extensions** and turn Bookmarks on. Then run:

```sh
pst acme.bookmarks list
```

It prints `[]`. The second project has its own storage, so the bookmarks from `~/my-tools` do not appear. A bookmark added here does not appear in `~/my-tools`.

## 10. Check the extension

Check the source without installing it:

```sh
pst extensions check ~/bookmarks
```

It prints `Errors: 0` and lists the four commands with their CLI paths. If it reports `extension_import_failed` with `Could not resolve: "@pstdio/sdk/extensions"`, run `bun install` in `~/bookmarks` first. It reports invalid IDs, missing references, unknown icons, and features your Prompt Studio does not support.

Exercise the installed commands through the CLI and workbench. Demo extensions do not carry their own automated suites; production extension tests should cover supported user behavior through public APIs.

[Smoke checks](0006-smoke-checks.md) explains `pst extensions test`, which opens your pages in a real browser and reports errors.

When you update Prompt Studio, run the check again. If it reports `extension_manifest_unsupported_api_version`, follow the repair it prints.

## Next steps

- Let an agent build the next tool. Prompt Studio Skills, installed in every new project, includes a skill for writing extensions. Run `pst agents setup <agent-id>` in your project, then describe the tool you want.
- Add inspectors, editors, and custom modes with the [Workbench cookbook](0002-workbench-cookbook.md).
- React to commands and events with the [Automation cookbook](0003-automation.md).
- Add buttons and side panels to a view with [Compose a view](0013-compose-a-view.md). It needs extension API 0.7.0.
- Build a custom page with a webview. See [Webviews and storage](../../references/extensions/0005-webview-and-storage-api.md).
- Show a conversation with an agent in your tool. See [Native chat views](../../references/extensions/0028-native-chat.md).
- Give items short numbers such as PS-12. See [Resource numbers](../../references/sdk/0002-resources.md#resource-numbers).
- Look up every contribution in the [extension API reference](../../references/extensions/0001-api.md) and the [manifest rules](../../references/extensions/0002-manifest-and-installation.md).

*Updated at: 2026-12-27*
