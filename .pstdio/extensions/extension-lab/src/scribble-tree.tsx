import { l10n } from "@pstdio/sdk/extensions";
import { defineComponentView, renderTreeRow, TreeAction } from "@pstdio/sdk/extensions/components";
import { type ScribbleBook, type ScribbleDocument, scribbleBooks } from "./apps/scribble-data";
import { readExampleState } from "./example-state";
import { treePresentation } from "./presentations";
import { renameScribblePage, scribbleTitleInput } from "./scribble-commands";
import { filterScribbleDocuments, moveScribbleDocument } from "./scribble-pages-state";
import { readScribblePageEntries, updateScribblePageFields } from "./scribble-pages-storage";
import { scribbleDocumentPage, scribbleHomePage, scribbleResource } from "./scribble-refs";
import { shownTitle } from "./scribble-title";
import { examplesChanged } from "./state-events";

/** Rename happens in the row. The other entries of its menu come from the page's own Actions. */
const renderScribbleRow = (id: string) =>
  renderTreeRow(
    <TreeAction
      id="rename"
      label={l10n("commands.scribbleRenamePage", "Rename note")}
      icon="pencil"
      command={renameScribblePage.ref}
      params={{ scribbleDocumentId: id }}
      input={{ title: scribbleTitleInput }}
      inputPresentation={{ kind: "inline", field: "title", placement: "replace" }}
    />,
  );

const bookNodeId = (book: ScribbleBook) => `book:${book}`;

export const scribbleTree = defineComponentView({
  id: "scribble-pages",
  title: l10n("views.scribblePages", "Notebooks"),
  presentation: treePresentation,
  source: {
    searchable: true,
    searchPlaceholder: l10n("scribble.searchPages", "Find a note"),
    refreshEvents: [examplesChanged],
    defaultExpandedNodeIds: scribbleBooks.map(bookNodeId),
    body: async (ctx, { filter }) => {
      const state = await readExampleState(ctx.storage, "scribble");
      const documents = filterScribbleDocuments(state, filter);
      const noteNode = (document: ScribbleDocument) => {
        const favorite = state.favoriteIds.includes(document.id);
        const resource = scribbleResource(document.id, document.title, favorite, ctx);
        return {
          label: shownTitle(document.title),
          icon: document.icon,
          ...renderScribbleRow(document.id),
          // The tree shows a resource's own icon, so the icon picker's choice appears here too.
          resource: { ...resource, icon: document.icon },
          target: { kind: "page" as const, page: scribbleDocumentPage, resource },
        };
      };
      const favorites = documents.filter(({ id }) => state.favoriteIds.includes(id));
      return [
        {
          id: "home",
          collapsible: false,
          nodes: [
            {
              id: "all-notes",
              label: l10n("views.scribbleNotes", "All notes"),
              icon: "library",
              target: { kind: "page" as const, page: scribbleHomePage },
            },
          ],
        },
        ...(favorites.length
          ? [
              {
                id: "favorites",
                label: l10n("scribble.favorites", "Favorites"),
                collapsible: false,
                nodes: favorites.map((document) => ({ id: `favorite:${document.id}`, ...noteNode(document) })),
              },
            ]
          : []),
        {
          id: "notebooks",
          label: l10n("views.scribblePages", "Notebooks"),
          collapsible: false,
          emptyState: { title: l10n("scribble.emptySearch", "No matching notes") },
          nodes: scribbleBooks
            .map((book) => ({
              id: bookNodeId(book),
              label: book,
              icon: "folder-open",
              collapsible: true,
              canDrop: true,
              metadata: { book },
              children: documents
                .filter((document) => document.book === book)
                .map((document) => ({
                  id: document.id,
                  canDrag: true,
                  canDrop: true,
                  metadata: { book },
                  ...noteNode(document),
                })),
            }))
            .filter((folder) => !filter?.trim() || folder.children.length),
        },
      ];
    },
    // Dropping on a notebook appends the note to it; dropping on a note joins that note's notebook.
    onMove: async (ctx, { source, target, position }) => {
      const entries = await readScribblePageEntries(ctx.storage);
      const book = target?.metadata?.book as ScribbleBook | undefined;
      const targetId = target?.id === (book && bookNodeId(book)) ? undefined : target?.id;
      const documents = moveScribbleDocument(
        entries.map((entry) => entry.document),
        source.id,
        targetId,
        position,
      );
      const index = documents.findIndex((document) => document.id === source.id);
      const positions = new Map(entries.map((entry) => [entry.document.id, entry.position]));
      await updateScribblePageFields(ctx.storage, source.id, {
        ...(book ? { book } : {}),
        position: ctx.storage.positions.between(
          positions.get(documents[index - 1]?.id),
          positions.get(documents[index + 1]?.id),
        ),
      });
      await ctx.events.emit(examplesChanged, { name: "scribble" });
    },
  },
});
