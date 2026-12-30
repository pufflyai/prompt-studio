import { defineNavigationItem, definePage, defineView, workbenchModes } from "@pstdio/sdk/extensions";
import { Action, Table } from "@pstdio/sdk/extensions/components";
import { bookmarksChanged, readBookmarks, setRead } from "./bookmarks";
import { addBookmark, deleteBookmarks, toggleRead } from "./commands";

export const bookmarkTable = defineView({
  id: "bookmark-table",
  title: "Bookmarks",
  body: {
    kind: "composed",
    render: () => (
      <>
        <Table
          refreshEvents={[bookmarksChanged]}
          columns={[
            { id: "title", label: "Title" },
            { id: "url", label: "URL" },
            { id: "read", label: "Read", type: "boolean" },
          ]}
          defaultViews={[
            { id: "all", title: "All" },
            {
              id: "unread",
              title: "Unread",
              filter: { conjunction: "and", rules: [{ attributeId: "read", condition: "is", value: false }] },
            },
          ]}
          defaultActiveViewId="all"
          onRowActivate={async (ctx, { row }) => {
            await setRead(ctx.storage, row.id, true);
            await ctx.events.emit(bookmarksChanged, { ids: [row.id] });
          }}
          query={async (ctx) => {
            const bookmarks = await readBookmarks(ctx.storage);
            return {
              rows: bookmarks.map(({ id, title, url, read }) => ({ id, values: { title, url, read } })),
            };
          }}
        />
        <Action subject="view" variant="primary" icon="plus" command={addBookmark.ref} />
        <Action subject="row" icon="check" command={toggleRead.ref} />
        <Action subject="rows" icon="trash-2" label="Delete" destructive command={deleteBookmarks.ref} />
      </>
    ),
  },
});

export const bookmarksPage = definePage({
  id: "bookmarks",
  title: "Bookmarks",
  path: "bookmarks",
  icon: "bookmark",
  mode: workbenchModes.project,
  view: bookmarkTable.ref,
});

export const bookmarksNavigation = defineNavigationItem({
  id: "bookmarks",
  label: "Bookmarks",
  icon: "bookmark",
  owner: workbenchModes.project,
  action: { kind: "page", page: bookmarksPage.ref },
});
