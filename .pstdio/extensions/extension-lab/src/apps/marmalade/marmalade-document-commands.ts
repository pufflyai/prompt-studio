import { defineCommand, l10n, params } from "@pstdio/sdk/extensions";
import { assertSaved, labKey, snapshot } from "../../lab-records";
import { createBlankMarmaladeState, marmaladeSampleId } from "./marmalade-data";
import { emptyMarmaladeHistory } from "./marmalade-history";
import { emitMarmaladeChange, mutateMarmalade } from "./marmalade-mutations";
import { marmaladeDocumentKind, marmaladeResource, openMarmaladeDocument } from "./marmalade-refs";
import {
  inMarmaladeOrder,
  marmaladeDocumentSnapshot,
  marmaladeJson,
  marmaladeKeys,
  marmaladePresentationRecord,
  readMarmaladeDocuments,
  readMarmaladeEntry,
} from "./marmalade-storage";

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
      const id = ctx.storage.records.ids.create();
      const title = nextTitle(documents.map(({ document }) => document.title));
      const state = createBlankMarmaladeState(id, title);
      const keys = marmaladeKeys(id);
      const [document, history] = await Promise.all([
        marmaladeDocumentSnapshot(ctx.storage, state.document),
        snapshot(ctx.storage, emptyMarmaladeHistory),
      ]);
      const values = { document, history, presentation: marmaladeJson(marmaladePresentationRecord(state)) };
      const edits = (["document", "history", "presentation"] as const).map((name) => ({
        id: labKey(ctx.storage, keys[name]),
        kind: "marmalade",
        replace: values[name],
      }));
      assertSaved(
        await ctx.storage.records.commit({
          operationId: ctx.storage.records.ids.create(),
          conditional: true,
          localGuards: edits.map(({ id }) => ({ id, at: null })),
          edits,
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
        operationId: ctx.storage.records.ids.create(),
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
      assertSaved(
        await ctx.storage.records.commit({
          operationId: ctx.storage.records.ids.create(),
          edits: Object.values(marmaladeKeys(documentId)).map((key) => ({
            kind: "marmalade",
            id: labKey(ctx.storage, key),
            delete: true as const,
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
        operationId: ctx.storage.records.ids.create(),
      });
      return { id: marmaladeSampleId };
    }),
});
/** Lets the host refresh an open document's label and drop a deleted one. */
export const resolveMarmaladeDocument = defineCommand({
  id: "marmalade.documents.resolve",
  title: l10n("commands.marmaladeResolve", "Resolve document"),
  run: async (ctx) => {
    const entry = ctx.resource && (await readMarmaladeEntry(ctx.storage, ctx.resource.id));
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
