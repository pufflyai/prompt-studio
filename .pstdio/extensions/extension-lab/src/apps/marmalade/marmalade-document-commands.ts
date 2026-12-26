import { defineCommand, l10n, params } from "@pstdio/sdk/extensions";
import { createBlankMarmaladeState, marmaladeSampleId } from "./marmalade-data";
import { emptyMarmaladeHistory } from "./marmalade-history";
import { emitMarmaladeChange, mutateMarmalade } from "./marmalade-mutations";
import { marmaladeDocumentKind, marmaladeResource, openMarmaladeDocument } from "./marmalade-refs";
import {
  assertMarmaladeSaved,
  inMarmaladeOrder,
  marmaladeJson,
  marmaladeKeys,
  marmaladePresentationRecord,
  readMarmaladeDocuments,
} from "./marmalade-storage";
import { marmaladeDocumentRecordKind } from "./marmalade-storage-values";

// The host fills this from the open document or the chosen row: the resource type followed by "Id".
const target = { marmaladeDocumentId: params.text({ required: true, resolvedFrom: "resource" }) };

const nextTitle = (titles: string[]) => {
  let number = 1;
  while (titles.includes(`Untitled ${number}`)) number += 1;
  return `Untitled ${number}`;
};
export const createMarmaladeDocument = defineCommand({
  id: "marmalade.documents.create",
  title: l10n("commands.marmaladeCreate", "New document"),
  cli: { path: ["marmalade", "documents", "create"] },
  mutating: true,
  params: {},
  run: (ctx) =>
    inMarmaladeOrder(ctx.projectId, async () => {
      const documents = await readMarmaladeDocuments(ctx.storage);
      const id = ctx.storage.ids.create();
      const title = nextTitle(documents.map(({ document }) => document.title));
      const state = createBlankMarmaladeState(id, title);
      const keys = marmaladeKeys(id);
      const now = new Date().toISOString();
      const record = {
        version: 2,
        kind: marmaladeDocumentRecordKind,
        createdAt: now,
        editedAt: now,
        document: state.document,
      };
      const values = {
        document: record,
        history: emptyMarmaladeHistory,
        presentation: marmaladePresentationRecord(state),
      };
      assertMarmaladeSaved(
        await ctx.storage.records.commit({
          operationId: ctx.storage.ids.create(),
          edits: (["document", "history", "presentation"] as const).map((name) => ({
            recordId: ctx.storage.records.id(keys[name]),
            replace: marmaladeJson(values[name]),
          })),
        }),
      );
      await emitMarmaladeChange(ctx, id);
      ctx.navigation.open(openMarmaladeDocument(id, title, ctx));
      return { id, title };
    }),
});
export const listMarmaladeDocuments = defineCommand({
  id: "marmalade.documents.list",
  title: l10n("commands.marmaladeList", "List Marmalade documents"),
  cli: { path: ["marmalade", "documents", "list"] },
  run: async (ctx) =>
    (await readMarmaladeDocuments(ctx.storage)).map(({ document: { layers, ...document }, editedAt }) => ({
      ...document,
      layers: layers.length,
      editedAt,
    })),
});
export const renameMarmaladeDocument = defineCommand({
  id: "marmalade.documents.rename",
  title: l10n("commands.marmaladeRename", "Rename document"),
  cli: { path: ["marmalade", "documents", "rename"] },
  mutating: true,
  params: { ...target, title: params.text({ required: true, label: l10n("marmalade.documentTitle", "Title") }) },
  resourceMutation: {
    kind: "rename",
    resourceType: marmaladeDocumentKind.id,
    idParam: "marmaladeDocumentId",
    labelParam: "title",
  },
  run: (ctx, { marmaladeDocumentId: documentId, title }) =>
    inMarmaladeOrder(ctx.projectId, async () => {
      await mutateMarmalade(ctx, {
        documentId,
        action: { type: "document", changes: { title } },
        operationId: ctx.storage.ids.create(),
      });
      return { id: documentId, title: title.trim() };
    }),
});
export const deleteMarmaladeDocument = defineCommand({
  id: "marmalade.documents.delete",
  title: l10n("commands.marmaladeDelete", "Delete document"),
  description: l10n(
    "commands.marmaladeDeleteDescription",
    "This deletes the drawing, its layers and its undo history. You cannot undo it.",
  ),
  cli: { path: ["marmalade", "documents", "delete"] },
  mutating: true,
  params: target,
  resourceMutation: { kind: "remove", resourceType: marmaladeDocumentKind.id, idParam: "marmaladeDocumentId" },
  run: (ctx, { marmaladeDocumentId: documentId }) =>
    inMarmaladeOrder(ctx.projectId, async () => {
      if (documentId === marmaladeSampleId) throw new Error("The Great Wave sample stays. Restore it instead.");
      assertMarmaladeSaved(
        await ctx.storage.records.commit({
          operationId: ctx.storage.ids.create(),
          edits: Object.values(marmaladeKeys(documentId)).map((key) => ({
            recordId: ctx.storage.records.id(key),
            deleted: true,
          })),
        }),
      );
      ctx.resources.removed({ type: marmaladeDocumentKind.id, id: documentId });
      await emitMarmaladeChange(ctx, documentId);
      return { id: documentId };
    }),
});
export const restoreMarmaladeSample = defineCommand({
  id: "marmalade.documents.restore",
  title: l10n("commands.marmaladeRestore", "Restore sample"),
  cli: { path: ["marmalade", "documents", "restore"] },
  mutating: true,
  params: {},
  run: (ctx) =>
    inMarmaladeOrder(ctx.projectId, async () => {
      await mutateMarmalade(ctx, {
        documentId: marmaladeSampleId,
        action: { type: "reset" },
        operationId: ctx.storage.ids.create(),
      });
      return { id: marmaladeSampleId };
    }),
});
/** Lets the host refresh an open document's label and drop a deleted one. */
export const resolveMarmaladeDocument = defineCommand({
  id: "marmalade.documents.resolve",
  title: l10n("commands.marmaladeResolve", "Resolve document"),
  run: async (ctx) => {
    const entry = (await readMarmaladeDocuments(ctx.storage)).find(({ document }) => document.id === ctx.resource?.id);
    return entry ? marmaladeResource(entry.document.id, entry.document.title, ctx) : null;
  },
});
export const documentCommands = {
  "marmalade.documents.create": createMarmaladeDocument,
  "marmalade.documents.list": listMarmaladeDocuments,
  "marmalade.documents.rename": renameMarmaladeDocument,
  "marmalade.documents.delete": deleteMarmaladeDocument,
  "marmalade.documents.restore": restoreMarmaladeSample,
  "marmalade.documents.resolve": resolveMarmaladeDocument,
};
