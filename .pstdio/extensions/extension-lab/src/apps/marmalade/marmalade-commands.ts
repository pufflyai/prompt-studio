import { type CommandContext, defineCommand, l10n, params } from "@pstdio/sdk/extensions";
import { labKey } from "../../lab-records";
import type { MarmaladeAction } from "./marmalade.types";
import { documentCommands } from "./marmalade-document-commands";
import { marmaladeEditingState } from "./marmalade-editing-state";
import { marmaladeChanged } from "./marmalade-events";
import { exportMarmalade } from "./marmalade-export-command";
import { renameMarmaladeLayer } from "./marmalade-layer-commands";
import { marmaladePresentationResult, mutateMarmalade } from "./marmalade-mutations";
import { documentParam, marmaladeDocumentId } from "./marmalade-refs";
import {
  inMarmaladeOrder,
  marmaladeJson,
  marmaladeKeys,
  marmaladeViewState,
  readMarmaladeDocument,
  readMarmaladePresentationRecord,
} from "./marmalade-storage";

const action = params.json<MarmaladeAction, { required: true }>({ required: true });
const readView = async (ctx: Pick<CommandContext, "storage">, documentId: string) => {
  const current = await readMarmaladeDocument(ctx.storage, documentId);
  return marmaladeViewState(current.state, current.history);
};
export const readMarmalade = defineCommand({
  id: "marmalade.read",
  title: l10n("commands.marmaladeRead", "Read Marmalade document"),
  cli: { path: ["marmalade", "read"] },
  params: documentParam,
  run: (ctx, input) =>
    inMarmaladeOrder(ctx.projectId, () => readView(ctx, marmaladeDocumentId(ctx.resource, input.documentId))),
});
export const editMarmalade = defineCommand({
  id: "marmalade.edit",
  title: l10n("commands.marmaladeEdit", "Edit Marmalade document"),
  cli: { path: ["marmalade", "edit"] },
  mutating: true,
  params: { action, ...documentParam },
  run: (ctx, input) =>
    inMarmaladeOrder(ctx.projectId, async () => {
      const documentId = marmaladeDocumentId(ctx.resource, input.documentId);
      await mutateMarmalade(ctx, { documentId, action: input.action, operationId: ctx.storage.records.ids.create() });
      // Direct CLI edits return the composed document response.
      return readView(ctx, documentId);
    }),
});
export const loadMarmalade = defineCommand({
  id: "marmalade.session.read",
  title: l10n("commands.marmaladeRead", "Read Marmalade document"),
  cli: { path: ["marmalade", "session", "read"] },
  params: documentParam,
  run: (ctx, input) =>
    inMarmaladeOrder(ctx.projectId, async () => {
      const documentId = marmaladeDocumentId(ctx.resource, input.documentId);
      const keys = marmaladeKeys(documentId);
      const view = await readView(ctx, documentId);
      return {
        value: marmaladeJson(marmaladeEditingState(view)),
        sources: [
          {
            id: "document",
            read: { commandId: `${ctx.extensionId}.command.marmalade.session.read`, params: { documentId } },
            dependsOn: [marmaladeChanged],
            dependency: { recordIds: [keys.document, keys.history].map((key) => labKey(ctx.storage, key)) },
          },
          {
            id: "presentation",
            read: { commandId: `${ctx.extensionId}.command.marmalade.presentation.read`, params: { documentId } },
            dependsOn: [marmaladeChanged],
            dependency: { recordId: labKey(ctx.storage, keys.presentation) },
          },
        ],
      };
    }),
});
export const readMarmaladePresentation = defineCommand({
  id: "marmalade.presentation.read",
  title: l10n("commands.marmaladePresentationRead", "Read Marmalade presentation"),
  cli: { path: ["marmalade", "presentation", "read"] },
  params: documentParam,
  run: (ctx, input) =>
    inMarmaladeOrder(ctx.projectId, async () => {
      const documentId = marmaladeDocumentId(ctx.resource, input.documentId);
      return marmaladePresentationResult((await readMarmaladePresentationRecord(ctx.storage, documentId)).values);
    }),
});
export const executeMarmalade = defineCommand({
  id: "marmalade.session.execute",
  title: l10n("commands.marmaladeEdit", "Edit Marmalade document"),
  cli: { path: ["marmalade", "session", "execute"] },
  mutating: true,
  params: { action, operationId: params.text(), historyBoundary: params.text(), ...documentParam },
  run: (ctx, input) =>
    inMarmaladeOrder(ctx.projectId, () =>
      mutateMarmalade(ctx, {
        documentId: marmaladeDocumentId(ctx.resource, input.documentId),
        action: input.action,
        operationId: input.operationId ?? ctx.storage.records.ids.create(),
        historyBoundary: input.historyBoundary,
      }),
    ),
});
export const marmaladeCommands = {
  "marmalade.export": exportMarmalade,
  "marmalade.read": readMarmalade,
  "marmalade.edit": editMarmalade,
  "marmalade.session.read": loadMarmalade,
  "marmalade.presentation.read": readMarmaladePresentation,
  "marmalade.session.execute": executeMarmalade,
  "marmalade.layers.rename": renameMarmaladeLayer,
  ...documentCommands,
};
