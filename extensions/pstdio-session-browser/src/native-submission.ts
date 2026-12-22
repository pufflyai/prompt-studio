import { projectRecordId } from "@pstdio/sdk/data";
import type { ChatDraft, ExtensionContextBase, HarnessOperation } from "@pstdio/sdk/extensions";

export const nativeSubmissionObservationId = (ctx: ExtensionContextBase, id: string) =>
  projectRecordId(ctx.projectId, `native-inputs:${id}`);

// A single session marker covers new, updated and deleted submissions.
const nativeSubmissionChange = (ctx: ExtensionContextBase, id: string, operationId: string) => ({
  id: nativeSubmissionObservationId(ctx, id),
  kind: "native-inputs",
  set: { "/operationId": operationId },
});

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
type NativeSessionObservation = { status: string; lastRequestStarted: string | null };
const matchesObservation = (current: NativeSessionObservation | null, observed: NativeSessionObservation) =>
  current?.status === observed.status && current.lastRequestStarted === observed.lastRequestStarted;
const isActiveRequest = (session: NativeSessionObservation) =>
  ["in_progress", "awaiting_input", "queued"].includes(session.status);
const isFailedRequest = (session: NativeSessionObservation) => ["failed", "disconnected"].includes(session.status);
const ownsStartedRequest = (value: NativeSubmission, draftClientId?: string) =>
  Boolean(draftClientId) &&
  value.draftClientId === draftClientId &&
  typeof value.requestStarted === "string" &&
  value.requestStarted !== value.previousRequest;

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
  const recordId = projectRecordId(ctx.projectId, `native-input:${ctx.storage.records.ids.create()}`);
  const operationId = ctx.storage.records.ids.create();
  const result = await ctx.storage.records.commit({
    operationId,
    edits: [
      { id: recordId, kind: "native-input", replace: { ...submission } },
      nativeSubmissionChange(ctx, id, operationId),
    ],
  });
  if (result.state === "refused") {
    await ctx.storage.files.delete(file.id);
    throw new Error("Could not save this input.");
  }
  return recordId;
};
/** The newest submitted native input of a conversation. */
export const readNativeSubmissions = async (ctx: ExtensionContextBase, id: string) => {
  const page = await ctx.storage.records.query({
    kind: "native-input",
    where: { "/sessionId": id },
    orderBy: "/createdAt",
    desc: true,
    limit: 1,
  });
  return Promise.all(
    page.rows.map(async (record) => {
      const value = record.value as unknown as NativeSubmission;
      if (!value || typeof value.fileId !== "string" || value.sessionId !== id)
        throw new Error("The saved native input needs recovery. Its record has been kept.");
      const body = JSON.parse(
        new TextDecoder().decode(await ctx.storage.files.getBytes(value.fileId)),
      ) as NativeSubmissionBody;
      return { recordId: record.id, value, body };
    }),
  );
};
export const updateNativeSubmission = async (
  ctx: ExtensionContextBase,
  recordId: string,
  update: Partial<Pick<NativeSubmission, "state" | "hidden" | "requestStarted">>,
  sessionId?: string,
) => {
  const record = await ctx.storage.records.get(recordId);
  if (!record) return;
  if (record.kind !== "native-input") throw new Error("Invalid submitted input.");
  const value = { ...(record.value as unknown as NativeSubmission), ...update };
  if (sessionId && value.sessionId !== sessionId)
    throw new Error("This submitted input does not belong to this conversation.");
  const operationId = ctx.storage.records.ids.create();
  const changed = nativeSubmissionChange(ctx, value.sessionId, operationId);
  const remove = value.hidden && (value.state === "confirmed" || value.state === "recovered");
  const result = await ctx.storage.records.commit({
    operationId,
    conditional: true,
    observed: record.at,
    edits: [
      remove
        ? { id: recordId, kind: "native-input", delete: true }
        : { id: recordId, kind: "native-input", replace: { ...value } },
      changed,
    ],
  });
  if (result.state === "refused") throw new Error("This submitted input changed. Try again.");
  if (remove) await ctx.storage.files.delete(value.fileId);
};

/** Read after the native records so an older observation cannot settle a newly submitted input. */
export const isCurrentNativeObservation = async (
  ctx: ExtensionContextBase,
  id: string,
  session: NativeSessionObservation,
) => matchesObservation(await ctx.sessions.get(id), session);

const readPendingNativeSubmissions = async (ctx: ExtensionContextBase, id: string) => {
  const page = await ctx.storage.records.query({
    kind: "native-input",
    where: { "/sessionId": id, "/state": "pending" },
    orderBy: "/createdAt",
    desc: true,
    limit: 100,
  });
  return page.rows.flatMap((record) => {
    const value = record.value as unknown as NativeSubmission;
    return value.sessionId === id && value.state === "pending" ? [{ recordId: record.id, value }] : [];
  });
};

/**
 * Settle accepted native inputs once the session has moved past them, so hidden ones are deleted.
 * A failed input goes back to the composer once; it stays visible with its failure notice until hidden.
 */
export const confirmNativeInputs = async (
  ctx: ExtensionContextBase,
  id: string,
  session: NativeSessionObservation,
  /** Resolves false when the watch closed before the input was written. */
  returnInput: (draft: ChatDraft) => Promise<boolean>,
  draftClientId?: string,
  refreshSession?: () => void,
) => {
  const active = isActiveRequest(session);
  if (active && !refreshSession) return;
  // A storage hint may be the first evidence of a new failed run. Only the invoking watch may
  // refresh from that receipt, and the receipt must identify the run it started.
  const canSettle = (value: NativeSubmission) => !active && value.previousRequest !== session.lastRequestStarted;
  const records = (await readPendingNativeSubmissions(ctx, id)).filter(
    ({ value }) => canSettle(value) || (refreshSession && ownsStartedRequest(value, draftClientId)),
  );
  if (!records.length) return;
  const matchesFailedReceipt = (current: NativeSessionObservation | null) =>
    current &&
    isFailedRequest(current) &&
    records.some(
      ({ value }) => ownsStartedRequest(value, draftClientId) && value.requestStarted === current.lastRequestStarted,
    );
  const current = await ctx.sessions.get(id);
  if (!matchesObservation(current, session)) {
    if (refreshSession && matchesFailedReceipt(current)) refreshSession();
    return;
  }
  const failed = isFailedRequest(session);
  for (const { recordId, value } of records.filter(({ value }) => canSettle(value))) {
    if (!failed || (value.requestStarted !== undefined && value.requestStarted !== session.lastRequestStarted)) {
      await updateNativeSubmission(ctx, recordId, { state: "confirmed" });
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
      await updateNativeSubmission(ctx, recordId, { state: "recovered" });
  }
};
