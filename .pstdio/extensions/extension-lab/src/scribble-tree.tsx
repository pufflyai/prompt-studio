import { defineView, l10n } from "@pstdio/sdk/extensions";
import { Tree } from "@pstdio/sdk/extensions/components";
import { type ScribbleBook, type ScribbleDocument, scribbleBooks } from "./apps/scribble-data";
import { readExampleState } from "./example-state";
import { publishScribbleChange, renameScribblePage, scribbleTitleInput } from "./scribble-commands";
import { filterScribbleDocuments, moveScribbleDocument } from "./scribble-pages-state";
import { readScribblePageEntries, updateScribblePageFields } from "./scribble-pages-storage";
import { scribbleDocumentPage, scribbleResource } from "./scribble-refs";
import { shownTitle } from "./scribble-title";
import { examplesChanged } from "./state-events";

const bookNodeId = (book: ScribbleBook) => `book:${book}`;

export const scribbleTree = defineView({
  id: "scribble-pages",
  title: l10n("views.scribblePages", "Notebooks"),
  body: {
    kind: "composed",
    render: () => (
      <Tree
        searchable
        searchPlaceholder={l10n("scribble.searchPages", "Find a note")}
        refreshEvents={[examplesChanged]}
        defaultExpandedNodeIds={scribbleBooks.map(bookNodeId)}
        body={async (ctx, { filter }) => {
          const state = await readExampleState(ctx.storage, "scribble");
          const documents = filterScribbleDocuments(state, filter);
          const noteNode = (document: ScribbleDocument) => {
            const favorite = state.favoriteIds.includes(document.id);
            const resource = scribbleResource(document.id, document.title, favorite, ctx);
            return {
              label: shownTitle(document.title),
              icon: document.icon,
              // Rename happens in the row. The other entries of its menu come from the kind of resource.
              contextMenuActions: [
                {
                  id: "rename",
                  label: l10n("commands.scribbleRenamePage", "Rename note"),
                  icon: "pencil",
                  command: renameScribblePage.ref,
                  params: { scribbleDocumentId: document.id },
                  input: { title: scribbleTitleInput },
                  inputPresentation: { kind: "inline" as const, field: "title", placement: "replace" as const },
                },
              ],
              // The tree shows a resource's own icon, so the icon picker's choice appears here too.
              resource: { ...resource, icon: document.icon },
              target: { kind: "page" as const, page: scribbleDocumentPage, resource },
            };
          };
          const favorites = documents.filter(({ id }) => state.favoriteIds.includes(id));
          return [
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
        }}
        onMove={
          // Dropping on a notebook appends the note to it; dropping on a note joins that note's notebook.
          async (ctx, { source, target, position }) => {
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
            const moved = entries.find((entry) => entry.document.id === source.id)?.document;
            if (moved && book)
              await publishScribbleChange(ctx, moved, { field: "notebook", before: moved.book, after: book });
            await ctx.events.emit(examplesChanged, { name: "scribble" });
          }
        }
      />
    ),
  },
});
