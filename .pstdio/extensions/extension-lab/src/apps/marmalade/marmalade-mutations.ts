import type { CommandContext } from "@pstdio/sdk/extensions";
import { assertSaved, labKey, snapshot } from "../../lab-records";
import type { MarmaladeAction } from "./marmalade.types";
import { marmaladeEditingChanges, marmaladeEditingState } from "./marmalade-editing-state";
import { marmaladeChanged } from "./marmalade-events";
import { applyMarmaladeHistory } from "./marmalade-history";
import {
  applyMarmaladePresentation,
  isMarmaladePresentationAction,
  marmaladePresentation,
} from "./marmalade-presentation";
import {
  marmaladeDocumentSnapshot,
  marmaladeJson,
  marmaladeKeys,
  marmaladePresentationEdits,
  marmaladePresentationRecord,
  marmaladeViewState,
  readMarmaladeDocument,
  readMarmaladePresentationRecord,
} from "./marmalade-storage";

export const marmaladePresentationResult = (
  values: Awaited<ReturnType<typeof readMarmaladePresentationRecord>>["values"],
) => ({ changes: Object.entries(values).map(([key, value]) => ({ path: [key], value })), sourceIds: ["presentation"] });
type MarmaladeRecordName = keyof ReturnType<typeof marmaladeKeys>;
export const emitMarmaladeChange = (
  ctx: Pick<CommandContext, "events" | "extensionId" | "storage">,
  documentId: string,
  names: MarmaladeRecordName[] = ["document", "history", "presentation"],
) =>
  ctx.events.emit(
    marmaladeChanged,
    {},
    {
      refresh: {
        extensionId: ctx.extensionId,
        recordIds: names.map((name) => labKey(ctx.storage, marmaladeKeys(documentId)[name])),
      },
    },
  );
const currentResult = async (ctx: Pick<CommandContext, "storage">, documentId: string, presentation: boolean) => {
  if (presentation)
    return marmaladePresentationResult((await readMarmaladePresentationRecord(ctx.storage, documentId)).values);
  const current = await readMarmaladeDocument(ctx.storage, documentId);
  return {
    value: marmaladeJson(marmaladeEditingState(marmaladeViewState(current.state, current.history))),
    sourceIds: ["presentation"],
  };
};

interface MarmaladeMutation {
  documentId: string;
  action: MarmaladeAction;
  operationId: string;
  historyBoundary?: string;
  /** Names the native control being edited, so its reports join one history step. */
  controlId?: string;
}
/** The same domain authority serves CLI commands, command-backed shared sessions and native views. */
export const mutateMarmalade = async (
  ctx: Pick<CommandContext, "events" | "extensionId" | "storage">,
  { documentId, action, operationId, historyBoundary, controlId }: MarmaladeMutation,
) => {
  const keys = marmaladeKeys(documentId);
  const presentationOnly = isMarmaladePresentationAction(action);
  const previous = await ctx.storage.records.outcome(operationId);
  if (previous) {
    assertSaved(previous);
    const result = await currentResult(ctx, documentId, presentationOnly);
    await emitMarmaladeChange(ctx, documentId, presentationOnly ? ["presentation"] : undefined);
    return result;
  }
  if (presentationOnly) {
    const record = await readMarmaladePresentationRecord(ctx.storage, documentId);
    const values = applyMarmaladePresentation(record.values, record.layers, action);
    assertSaved(
      await ctx.storage.records.commit({
        operationId,
        edits: [
          {
            kind: "marmalade",
            id: labKey(ctx.storage, keys.presentation),
            set: {
              "/version": 1,
              ...marmaladePresentationEdits(record.values, values),
            },
          },
        ],
      }),
    );
    await emitMarmaladeChange(ctx, documentId, ["presentation"]);
    return marmaladePresentationResult((await readMarmaladePresentationRecord(ctx.storage, documentId)).values);
  }
  const current = await readMarmaladeDocument(ctx.storage, documentId);
  // A pointer-up already in flight must not resurrect a gesture cancelled by undo/redo.
  // Accepted operation retries above remain idempotent across later history boundaries.
  if (historyBoundary !== undefined && historyBoundary !== current.history.boundary)
    return {
      value: marmaladeJson(marmaladeEditingState(marmaladeViewState(current.state, current.history))),
      sourceIds: ["presentation"],
    };
  const next = applyMarmaladeHistory(
    current.state,
    current.history,
    action,
    controlId === undefined ? undefined : { id: controlId, at: Date.now() },
  );
  if (action.type === "undo" || action.type === "redo") next.history = { ...next.history, boundary: operationId };
  const presentation = marmaladePresentationRecord(next.state);
  // Undo must always refer to the document that produced it. Selection and zoom stay independently editable.
  const [document, history] = await Promise.all([
    marmaladeDocumentSnapshot(ctx.storage, next.state.document, current.createdAt),
    snapshot(ctx.storage, next.history),
  ]);
  assertSaved(
    await ctx.storage.records.commit({
      operationId,
      conditional: true,
      localGuards: current.localGuards,
      edits: [
        { kind: "marmalade", id: labKey(ctx.storage, keys.document), replace: document },
        { kind: "marmalade", id: labKey(ctx.storage, keys.history), replace: history },
        {
          kind: "marmalade",
          id: labKey(ctx.storage, keys.presentation),
          set: {
            "/version": 1,
            "/documentId": presentation.documentId,
            "/layers": marmaladeJson({ layers: presentation.layers }).layers,
            ...marmaladePresentationEdits(marmaladePresentation(current.state), presentation.values),
          },
        },
      ],
    }),
  );
  await emitMarmaladeChange(ctx, documentId);
  const acceptedPresentation = await readMarmaladePresentationRecord(ctx.storage, documentId);
  return {
    changes: [
      ...marmaladeEditingChanges(
        marmaladeViewState(current.state, current.history),
        marmaladeViewState(next.state, next.history),
      ),
      ...marmaladePresentationResult(acceptedPresentation.values).changes,
    ],
    // Record saves return receipts, not atomic accepted values. Keep one common document
    // reconciliation read so a concurrent participant's unrelated fields stay current.
    sourceIds: ["presentation"],
  };
};
