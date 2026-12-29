import { defineView, l10n } from "@pstdio/sdk/extensions";
import { Action, Activity, File, Include, Panel } from "@pstdio/sdk/extensions/components";
import { createScribblePage, editScribblePage } from "./scribble-commands";
import { toNoteLinks, toPageLinks } from "./scribble-links";
import { scribbleLinksView } from "./scribble-links-view";
import { readScribblePageEntries } from "./scribble-pages-storage";
import { splitTitle, withTitle } from "./scribble-title";
import { examplesChanged } from "./state-events";

export const scribbleDocumentView = defineView({
  id: "scribble-document",
  title: l10n("views.scribble-document", "Document"),
  icon: "file-text",
  body: {
    kind: "composed",
    render: () => (
      <>
        <File
          refreshEvents={[examplesChanged]}
          document={
            // A note is one document. Without this, a change to its metadata, such as the favorite, would open it anew
            // while someone types.
            { metadataKey: "sample" }
          }
          load={async (ctx, { renderer }) => {
            const entries = await readScribblePageEntries(ctx.storage);
            const page = entries.find((entry) => entry.document.id === renderer.resource?.id);
            if (!page) return { emptyState: { title: "Page not found", description: "This note was deleted." } };
            return {
              fileName: `${page.document.id}.md`,
              mimeType: "text/markdown",
              content: withTitle(page.document.title, toPageLinks(page.content, ctx), page.document.heading),
              editable: true,
              placeholder: "Write your note here…",
            };
          }}
          save={
            // The host saves one draft at a time and holds back refreshes while newer text is waiting.
            (ctx, { renderer, content }) => {
              if (!renderer.resource) throw new Error("Open a page to edit it");
              return editScribblePage(ctx, renderer.resource.id, splitTitle(toNoteLinks(content, ctx)));
            }
          }
        />
        <Action subject="view" command={createScribblePage.ref} icon="file-plus" />
        <Panel id="links" side="right" defaultOpen size={{ defaultPx: 240, minPx: 180, maxPx: 360 }}>
          <Include view={scribbleLinksView} />
        </Panel>
        <Activity />
      </>
    ),
  },
});
