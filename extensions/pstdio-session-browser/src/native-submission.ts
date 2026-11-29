import type { ChatDraft, ExtensionContextBase, HarnessOperation, StorageRecordIndex } from "@pstdio/sdk/extensions";

export const nativeSubmissionObservationId = (ctx: ExtensionContextBase, id: string) =>
  ctx.storage.records.id(`native-inputs:${id}`);
// Future submissions have new record IDs. One session anchor changes atomically with their history.
const nativeSubmissionChange = (ctx: ExtensionContextBase, id: string, operationId: string) => ({
  recordId: nativeSubmissionObservationId(ctx, id),
  set: { "/operationId": operationId },
});

export const nativeSubmissionIndex: StorageRecordIndex = {
  name: "native-inputs",
  fields: {
    sessionId: { path: ["sessionId"], type: "string" },
    // A retained native owner receives only the failed input it submitted.
    draftClientId: { path: ["draftClientId"], type: "string" },
    state: { path: ["state"], type: "string" },
    createdAt: { path: ["createdAt"], type: "string" },
  },
  equality: ["sessionId", "draftClientId"],
  orderBy: [{ field: "createdAt", direction: "desc" }],
};
interface NativeSubmission {
  sessionId: string;
  draftClientId?: string;
  fileId: string;
  previousRequest: string | null;
  requestStarted?: string | null;
  started: boolean;
  createdAt: string;
  /** "recovered": a failed input went back to the composer. "recovering" only appears on records written before PS-1405. */
  state: "pending" | "recovering" | "confirmed" | "recovered";
  hidden?: boolean;
}
interface NativeSubmissionBody {
  draft: ChatDraft;
  operation: HarnessOperation;
  message?: string;
}
export const saveNativeSubmission = async (
  ctx: ExtensionContextBase,
  id: string,
  body: NativeSubmissionBody,
  previousRequest: string | null,
  started: boolean,
  requestStarted?: string | null,
  draftClientId?: string,
) => {
  const file = await ctx.storage.files.put({
    name: "native-input.json",
    mimeType: "application/json",
    data: new TextEncoder().encode(JSON.stringify(body)),
  });
  const submission: NativeSubmission = {
    sessionId: id,
    ...(draftClientId && { draftClientId }),
    fileId: file.id,
    previousRequest,
    ...(requestStarted !== undefined && { requestStarted }),
    started,
    createdAt: new Date().toISOString(),
    state: started ? "pending" : "confirmed",
  };
  const recordId = ctx.storage.records.id(`native-input:${ctx.storage.ids.create()}`);
  const operationId = ctx.storage.ids.create();
  await ctx.storage.records.commit({
    operationId,
    edits: [{ recordId, replace: { ...submission } }, nativeSubmissionChange(ctx, id, operationId)],
  });
  return recordId;
};
/** The newest submitted native input of a conversation. */
export const readNativeSubmissions = async (ctx: ExtensionContextBase, id: string) => {
  const page = await ctx.storage.records.query({
    index: nativeSubmissionIndex.name,
    where: { field: "sessionId", op: "eq", value: id },
    limit: 1,
  });
  const records = await ctx.storage.records.readMany(page.records.map((row) => row.recordId));
  return Promise.all(
    records
      .filter((record) => record.exists && !record.deleted)
      .map(async (record) => {
        const value = record.value as unknown as NativeSubmission;
        if (!value || typeof value.fileId !== "string" || value.sessionId !== id)
          throw new Error("The saved native input needs recovery. Its record has been kept.");
        const body = JSON.parse(
          new TextDecoder().decode(await ctx.storage.files.getBytes(value.fileId)),
        ) as NativeSubmissionBody;
        return { recordId: record.recordId, value, body };
      }),
  );
};
export const updateNativeSubmission = async (
  ctx: ExtensionContextBase,
  recordId: string,
  update: Partial<Pick<NativeSubmission, "state" | "hidden" | "requestStarted">>,
  sessionId?: string,
) => {
  const record = await ctx.storage.records.read(recordId);
  if (!record.exists || record.deleted) return;
  const value = { ...(record.value as unknown as NativeSubmission), ...update };
  if (sessionId && value.sessionId !== sessionId)
    throw new Error("This submitted input does not belong to this conversation.");
  const operationId = ctx.storage.ids.create();
  const changed = nativeSubmissionChange(ctx, value.sessionId, operationId);
  if (value.hidden && (value.state === "confirmed" || value.state === "recovered")) {
    await ctx.storage.records.commit({ operationId, edits: [{ recordId, deleted: true }, changed] });
    await ctx.storage.files.delete(value.fileId);
    return;
  }
  await ctx.storage.records.commit({
    operationId,
    edits: [{ recordId, replace: { ...value } }, changed],
  });
};

/** Read after the native records so an older observation cannot settle a newly submitted input. */
export const isCurrentNativeObservation = async (
  ctx: ExtensionContextBase,
  id: string,
  session: { status: string; lastRequestStarted: string | null },
) => {
  const current = await ctx.sessions.get(id);
  return current?.status === session.status && current.lastRequestStarted === session.lastRequestStarted;
};

/**
 * Settle accepted native inputs once the session has moved past them, so hidden ones are deleted.
 * A failed input goes back to the composer once; it stays visible with its failure notice until hidden.
 */
export const confirmNativeInputs = async (
  ctx: ExtensionContextBase,
  id: string,
  session: { status: string; lastRequestStarted: string | null },
  /** Resolves false when the watch closed before the input was written. */
  returnInput: (draft: ChatDraft) => Promise<boolean>,
  draftClientId?: string,
) => {
  if (["in_progress", "awaiting_input", "queued"].includes(session.status)) return;
  const page = await ctx.storage.records.query({
    index: nativeSubmissionIndex.name,
    where: {
      all: [
        { field: "sessionId", op: "eq", value: id },
        { field: "state", op: "eq", value: "pending" },
      ],
    },
    limit: 100,
  });
  // Inputs whose preceding request is still observed cannot settle, so they need no authority read.
  const records = (await ctx.storage.records.readMany(page.records.map((row) => row.recordId))).filter(
    (record) =>
      (record.value as unknown as NativeSubmission | undefined)?.previousRequest !== session.lastRequestStarted,
  );
  if (!records.length || !(await isCurrentNativeObservation(ctx, id, session))) return;
  const failed = ["failed", "disconnected"].includes(session.status);
  for (const record of records) {
    const value = record.value as unknown as NativeSubmission | undefined;
    if (!record.exists || record.deleted || !value || value.sessionId !== id) continue;
    if (!failed || (value.requestStarted !== undefined && value.requestStarted !== session.lastRequestStarted)) {
      await updateNativeSubmission(ctx, record.recordId, { state: "confirmed" });
      continue;
    }
    // Another host may observe this session first. It must neither receive nor consume this input.
    if (!draftClientId || value.draftClientId !== draftClientId) continue;
    const { draft, operation } = JSON.parse(
      new TextDecoder().decode(await ctx.storage.files.getBytes(value.fileId)),
    ) as NativeSubmissionBody;
    // A tagged command keeps its command name only in the operation, so return the command as sent.
    const text = operation.kind === "command" ? operation.text : draft.text;
    if (await returnInput({ text, attachments: draft.attachments, values: {} }))
      await updateNativeSubmission(ctx, record.recordId, { state: "recovered" });
  }
};
