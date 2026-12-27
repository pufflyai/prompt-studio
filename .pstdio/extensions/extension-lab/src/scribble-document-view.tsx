import { l10n } from "@pstdio/sdk/extensions";
import { Action, Activity, defineComponentView, Panel, renderView } from "@pstdio/sdk/extensions/components";
import { filePresentation } from "./presentations";
import {
  changeScribbleIcon,
  createScribblePage,
  deleteScribblePage,
  editScribblePage,
  toggleScribbleFavorite,
} from "./scribble-commands";
import { toNoteLinks, toPageLinks } from "./scribble-links";
import { scribbleLinksView } from "./scribble-links-view";
import { readScribblePageEntries } from "./scribble-pages-storage";
import { scribbleDocumentKind } from "./scribble-refs";
import { splitTitle, withTitle } from "./scribble-title";
import { examplesChanged } from "./state-events";

const editor = defineComponentView({
  id: "scribble-document",
  title: l10n("views.scribble-document", "Document"),
  icon: "file-text",
  presentation: filePresentation,
  source: {
    refreshEvents: [examplesChanged],
    // A note is one document. Without this, a change to its metadata, such as the favorite, would open it anew
    // while someone types.
    document: { metadataKey: "sample" },
    load: async (ctx, { renderer }) => {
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
    },
    // The host saves one draft at a time and holds back refreshes while newer text is waiting.
    save: (ctx, { renderer, content }) => {
      if (!renderer.resource) throw new Error("Open a page to edit it");
      return editScribblePage(ctx, renderer.resource.id, splitTitle(toNoteLinks(content, ctx)));
    },
  },
});

/** Notebook rows take the same page Actions, because a row and an open page are the same resource. */
export const scribbleDocumentView = renderView(editor, (body) => (
  <>
    <Action subject="view" command={createScribblePage.ref} icon="file-plus" />
    <Action subject={scribbleDocumentKind} command={changeScribbleIcon.ref} icon="smile" />
    <Action
      subject={scribbleDocumentKind}
      command={toggleScribbleFavorite.ref}
      label={l10n("scribble.addFavorite", "Add to favorites")}
      icon="star"
      when={{ metadata: { favorite: false } }}
    />
    <Action
      subject={scribbleDocumentKind}
      command={toggleScribbleFavorite.ref}
      label={l10n("scribble.removeFavorite", "Remove from favorites")}
      icon="star-off"
      when={{ metadata: { favorite: true } }}
    />
    <Action
      subject={scribbleDocumentKind}
      command={deleteScribblePage.ref}
      icon="trash-2"
      when={{ metadata: { sample: false } }}
    />
    <Panel
      id="links"
      view={scribbleLinksView.ref}
      side="right"
      defaultOpen
      size={{ defaultPx: 240, minPx: 180, maxPx: 360 }}
    />
    {body}
    <Activity />
  </>
));
