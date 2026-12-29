import { defineView, l10n } from "@pstdio/sdk/extensions";
import { Tree } from "@pstdio/sdk/extensions/components";
import { linkedNoteIds } from "./scribble-links";
import { readScribblePageEntries } from "./scribble-pages-storage";
import { scribbleDocumentPage, scribbleResource } from "./scribble-refs";
import { examplesChanged } from "./state-events";

/** The notes an open page links to, and the notes that link back to it. */
export const scribbleLinksView = defineView({
  id: "scribble-links",
  title: l10n("views.scribbleLinks", "Links"),
  icon: "link",
  body: {
    kind: "composed",
    render: () => (
      <Tree
        refreshEvents={[examplesChanged]}
        body={async (ctx, { renderer }) => {
          const id = renderer.resource?.id;
          const entries = await readScribblePageEntries(ctx.storage);
          const outgoing = linkedNoteIds(entries.find(({ document }) => document.id === id)?.content ?? "");
          const rows = (section: string, linked: typeof entries) =>
            linked.map(({ document, favorite }) => {
              const resource = { ...scribbleResource(document.id, document.title, favorite, ctx), icon: document.icon };
              return {
                id: `${section}:${document.id}`,
                label: resource.label,
                icon: document.icon,
                resource,
                // A linked note opens beside the one that mentions it.
                target: {
                  kind: "page" as const,
                  page: scribbleDocumentPage,
                  resource,
                  region: "side" as const,
                  open: "preview" as const,
                },
              };
            });
          return [
            {
              id: "outgoing",
              label: l10n("scribble.linkedNotes", "Linked notes"),
              collapsible: false,
              emptyState: { title: l10n("scribble.noLinkedNotes", "This note links to no other note") },
              nodes: rows(
                "outgoing",
                entries.filter(({ document }) => outgoing.includes(document.id)),
              ),
            },
            {
              id: "incoming",
              label: l10n("scribble.linkedFrom", "Linked from"),
              collapsible: false,
              emptyState: { title: l10n("scribble.noBacklinks", "No other note links here") },
              nodes: rows(
                "incoming",
                entries.filter(
                  ({ document, content }) => id && document.id !== id && linkedNoteIds(content).includes(id),
                ),
              ),
            },
          ];
        }}
      />
    ),
  },
});
