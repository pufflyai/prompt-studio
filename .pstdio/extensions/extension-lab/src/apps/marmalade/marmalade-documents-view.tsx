import { l10n } from "@pstdio/sdk/extensions";
import { Action, composeView, defineComponentView, renderView } from "@pstdio/sdk/extensions/components";
import {
  createMarmaladeDocument,
  deleteMarmaladeDocument,
  renameMarmaladeDocument,
  restoreMarmaladeSample,
} from "./marmalade-document-commands";
import { marmaladeChanged } from "./marmalade-events";
import { marmaladeDocumentKind, marmaladeResource, openMarmaladeDocument } from "./marmalade-refs";
import { inMarmaladeOrder, readMarmaladeDocuments } from "./marmalade-storage";
import { renderMarmaladeDocument } from "./marmalade-svg";

const documentsLayout = composeView("dataTable", ({ toolbar, content, pagination }) => (
  <>
    {toolbar}
    {content}
    {pagination}
  </>
));
// The table compares date columns by parsing them, so the text may read like a sentence and still sort.
const editedTime = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short", hourCycle: "h23" });
const documents = defineComponentView({
  id: "marmalade-documents",
  title: l10n("views.marmaladeDocuments", "Documents"),
  presentation: documentsLayout,
  source: {
    views: { kind: "view" },
    refreshEvents: [marmaladeChanged],
    initialPageSize: 25,
    defaultSettings: { rowNumbers: false, showStats: false, rowHeight: "tall" },
    columns: [
      { id: "preview", label: "Preview", filterable: false, renderer: { type: "image", fit: "contain" } },
      { id: "title", label: "Name", type: "string" },
      { id: "edited", label: "Last edited", type: "date" },
      { id: "size", label: "Size", type: "string" },
      { id: "layers", label: "Layers", type: "number" },
    ],
    query: async (ctx) => {
      const documents = await inMarmaladeOrder(ctx.projectId, () => readMarmaladeDocuments(ctx.storage));
      const rows = documents.map(async ({ document, editedAt }) => {
        const svg = await renderMarmaladeDocument(ctx, { document });
        return {
          id: document.id,
          values: {
            preview: {
              src: `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`,
              alt: `Preview of ${document.title}`,
            },
            title: document.title,
            size: `${document.width} × ${document.height} px`,
            layers: document.layers.length,
            edited: editedAt ? editedTime.format(new Date(editedAt)) : null,
          },
          resource: marmaladeResource(document.id, document.title, ctx),
        };
      });
      return { rows: await Promise.all(rows) };
    },
    onRowActivate: (ctx, { row }) =>
      ctx.navigation.open(openMarmaladeDocument(row.id, String(row.values.title ?? ""), ctx)),
  },
});

/** Rows take Rename, Restore and Delete from here, which keeps the bar above the canvas short. */
export const marmaladeDocumentsView = renderView(documents, (body) => (
  <>
    <Action subject="view" command={createMarmaladeDocument.ref} icon="file-plus" />
    <Action subject={marmaladeDocumentKind} command={renameMarmaladeDocument.ref} icon="pencil" />
    <Action
      subject={marmaladeDocumentKind}
      command={restoreMarmaladeSample.ref}
      icon="rotate-ccw"
      when={{ metadata: { sample: true } }}
    />
    <Action
      subject={marmaladeDocumentKind}
      command={deleteMarmaladeDocument.ref}
      icon="trash-2"
      when={{ metadata: { sample: false } }}
    />
    {body}
  </>
));
