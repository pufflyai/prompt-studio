import { l10n, params } from "@pstdio/sdk/extensions";
import { defineComponentView } from "@pstdio/sdk/extensions/components";
import { type ScribbleBook, scribbleBooks } from "./apps/scribble-data";
import { readExampleState } from "./example-state";
import { treePresentation } from "./presentations";
import { updateScribblePageCommand } from "./scribble-commands";
import { filterScribbleDocuments, moveScribbleDocument } from "./scribble-pages-state";
import { readScribblePageEntries, updateScribblePageFields } from "./scribble-pages-storage";
import { scribbleDocumentPage, scribbleResource } from "./scribble-refs";
import { examplesChanged } from "./state-events";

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
      return [
        {
          id: "notebooks",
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
                  label: document.title,
                  icon: document.icon,
                  canDrag: true,
                  canDrop: true,
                  metadata: { book },
                  contextMenuActions: [
                    {
                      id: "rename",
                      label: l10n("scribble.renamePage", "Rename note"),
                      icon: "pencil",
                      command: updateScribblePageCommand.ref,
                      params: { id: document.id },
                      input: {
                        title: params.text({
                          required: true,
                          label: l10n("scribble.pageName", "Note name"),
                          defaultValue: document.title,
                        }),
                      },
                      submitLabel: "Rename",
                    },
                  ],
                  // The tree shows a resource's own icon, so the icon picker's choice appears here too.
                  resource: { ...scribbleResource(document.id, document.title, ctx), icon: document.icon },
                  target: {
                    kind: "page" as const,
                    page: scribbleDocumentPage,
                    resource: scribbleResource(document.id, document.title, ctx),
                    open: "pin" as const,
                  },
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
