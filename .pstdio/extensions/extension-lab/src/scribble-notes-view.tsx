import { l10n } from "@pstdio/sdk/extensions";
import { Action, composeView, defineComponentView, renderView } from "@pstdio/sdk/extensions/components";
import { scribbleBooks } from "./apps/scribble-data";
import { createScribblePage } from "./scribble-commands";
import { readScribblePageEntries } from "./scribble-pages-storage";
import { scribbleDocumentPage, scribbleResource } from "./scribble-refs";
import { shownTitle } from "./scribble-title";
import { examplesChanged } from "./state-events";

/** The text of a note without its Markdown. */
const plainText = (markdown: string) =>
  markdown
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[#*_`>]/g, "")
    .replace(/\s+/g, " ")
    .trim();

const notes = defineComponentView({
  id: "scribble-notes",
  title: l10n("views.scribbleNotes", "All notes"),
  icon: "notebook-pen",
  presentation: composeView("resourceList", ({ toolbar, content, dialog }) => (
    <>
      {toolbar}
      {content}
      {dialog}
    </>
  )),
  source: {
    refreshEvents: [examplesChanged],
    emptyTitle: l10n("scribble.empty", "Write your first note"),
    attributes: [
      {
        id: "book",
        label: "Notebook",
        type: {
          kind: "enum",
          options: scribbleBooks.map((book) => ({ value: book, label: book, icon: "folder" })),
        },
        filterable: true,
        groupable: true,
      },
      {
        id: "preview",
        label: "Text",
        type: { kind: "string" },
        displayable: true,
        display: { kind: "text", position: "title" },
      },
      { id: "words", label: "Words", type: { kind: "string" }, displayable: true, display: { kind: "text" } },
    ],
    defaultSettings: { columnGrouping: "book", displayProperties: ["preview", "words"] },
    query: async (ctx) => ({
      rows: (await readScribblePageEntries(ctx.storage)).map(({ document, content, favorite }) => {
        const text = plainText(content);
        const opening = content.split(/\n{2,}/).find((block) => block.trim() && !block.startsWith("#")) ?? "";
        const resource = scribbleResource(document.id, document.title, favorite, ctx);
        return {
          id: document.id,
          title: shownTitle(document.title),
          attributes: {
            book: document.book,
            preview: plainText(opening),
            words: `${text ? text.split(" ").length : 0} words`,
          },
          resource: { ...resource, icon: document.icon },
          target: { kind: "page" as const, page: scribbleDocumentPage, resource },
        };
      }),
    }),
  },
});

export const scribbleNotesView = renderView(notes, (body) => (
  <>
    <Action subject="view" command={createScribblePage.ref} icon="file-plus" />
    {body}
  </>
));
