import { sessionAttachmentMimeTypesByExtension as attachmentTypes } from "@pstdio/sdk/api";
import type { CommandContext, ExtensionStorageApi, StorageRecord } from "@pstdio/sdk/extensions";
import { type DeliveryTransport, maxSlackFileBytes, type SlackFileResult, type SlackTarget } from "./delivery";
import { type Inbound, type InboundFile, readInbound, writeInbound } from "./inbound-store";
import { save, schemaValue } from "./store";

export const maxSlackFiles = 10;
export const maxSlackMessageFileBytes = 50 * 1024 * 1024;
const maxFileAttempts = 5;
// Slack can ask for a long pause. Hold the thread for at most this long per attempt.
const maxFileWaitMs = 120_000;
const maxCleanupDelayMs = 60 * 60 * 1000;

// Mirrors the host rule: a file extension decides the type. Without one, the host
// accepts only these MIME types, a narrower set than the extension map's values.
const attachableExtensions = new Set<string>(Object.keys(attachmentTypes));
const attachableTypes = new Set<string>(
  (["pdf", "xlsx", "png", "svg", "csv", "md", "txt"] as const).map((extension) => attachmentTypes[extension]),
);
const attachable = (name: string, mimeType: string | null) => {
  const dot = name.lastIndexOf(".");
  if (dot > 0 && dot < name.length - 1) return attachableExtensions.has(name.slice(dot + 1).toLowerCase());
  return !!mimeType && attachableTypes.has(mimeType);
};

type SkipReason = NonNullable<InboundFile["skipped"]>;
const limitReason = "over the limit of 10 files or 50 MB per message";
const skipReasons: Record<SkipReason, string> = {
  missing_scope: "the Slack app needs files:read",
  unsupported: "unsupported file type",
  too_large: "larger than 25 MB",
  limit: limitReason,
  unavailable: "Slack did not provide the file",
  rate_limited: "Slack limited file requests",
  retrieval_failed: "file retrieval failed after retries",
  failed: "the upload failed",
};

export const hasSkippedFiles = (event: Pick<Inbound, "attachments" | "extraFiles" | "extraFileNames"> | undefined) =>
  !!event?.extraFiles || !!event?.extraFileNames?.length || !!event?.attachments?.some((file) => file.skipped);

/**
 * Names every shared file so the agent knows what it received and what was left out.
 * Attached files are always listed. Left-out files are listed while they fit the
 * budget, and any rest are counted.
 */
export const slackFilesPrompt = (
  files: InboundFile[],
  { extraFileNames = [], extraFiles = 0 }: Pick<Inbound, "extraFileNames" | "extraFiles"> = {},
  budget = Number.POSITIVE_INFINITY,
  external = false,
) => {
  if (!files.length) return "";
  const line = (name: string, outcome: string) => `\n- ${JSON.stringify(name)}: ${outcome}`;
  const attached = files.filter((file) => file.fileId).map(({ name }) => line(name, "attached"));
  const left = [
    ...files.flatMap(({ name, fileId, skipped }) =>
      fileId
        ? []
        : [
            line(
              name,
              `not attached, ${skipReasons[skipped ?? "failed"].replace("Slack", external ? "The provider" : "Slack")}`,
            ),
          ],
    ),
    ...extraFileNames.map((name) => line(name, `not attached, ${limitReason}`)),
  ];
  const header = external ? "\n\nFiles shared with this message:" : "\n\nFiles shared with this Slack message:";
  const counted = (count: number) =>
    count ? `\n- ${count} more ${count === 1 ? "file" : "files"}: not attached, ${limitReason}` : "";
  const note = header + attached.join("");
  // List the most names that fit with the count line for the rest. Listing the
  // last name removes that line, so a full list can fit where a shorter one does not.
  let listed = 0;
  let length = note.length;
  for (let count = 0; count <= left.length; count++) {
    length += count ? left[count - 1]!.length : 0;
    if (length > budget) break;
    if (length + counted(left.length - count + extraFiles).length <= budget) listed = count;
  }
  return note + left.slice(0, listed).join("") + counted(left.length - listed + extraFiles);
};

const uploadFailure = (error: unknown): SkipReason => {
  const message = error instanceof Error ? error.message : "";
  if (/not supported/i.test(message)) return "unsupported";
  if (/maximum size/i.test(message)) return "too_large";
  return "failed";
};

type Wait = { waitMs: number; name: string; skipped: "rate_limited" | "retrieval_failed" };
const wait = (result: SlackFileResult, name: string): Wait | undefined => {
  if (result.kind === "rateLimited") return { waitMs: result.retryAfterMs, name, skipped: "rate_limited" };
  if (result.kind === "retry") return { waitMs: 1000, name, skipped: "retrieval_failed" };
};

const prepareFile = async (
  ctx: CommandContext,
  ref: NonNullable<Inbound["files"]>[number],
  index: number,
  usedBytes: number,
  read: (fileId: string, maxBytes?: number) => Promise<SlackFileResult>,
): Promise<InboundFile | Wait> => {
  const skip = (name: string, skipped: SkipReason): InboundFile => ({ slackFileId: ref.id, name, skipped });
  if (index >= maxSlackFiles) return skip(ref.name ?? ref.id, "limit");
  const info = await read(ref.id);
  const pending = wait(info, ref.name ?? ref.id);
  if (pending) return pending;
  if (info.kind === "unavailable" && info.reason) return skip(ref.name ?? ref.id, info.reason);
  if (info.kind !== "file") return skip(ref.name ?? ref.id, "unavailable");
  if (!attachable(info.name, info.mimeType)) return skip(info.name, "unsupported");
  if (info.size > maxSlackFileBytes) return skip(info.name, "too_large");
  if (usedBytes + info.size > maxSlackMessageFileBytes) return skip(info.name, "limit");
  const download = await read(ref.id, info.size);
  const downloading = wait(download, info.name);
  if (downloading) return downloading;
  if (download.kind === "unavailable" && download.reason) return skip(info.name, download.reason);
  if (download.kind !== "file" || !download.data) return skip(info.name, "unavailable");
  try {
    const uploaded = await ctx.sessions.uploadAttachment({
      name: download.name,
      data: download.data,
      mimeType: download.mimeType,
    });
    return { slackFileId: ref.id, name: download.name, fileId: uploaded.fileId, sizeBytes: download.size };
  } catch (error) {
    return skip(download.name, uploadFailure(error));
  }
};

// Uploads whose outcome could not be saved. The next pass records the same upload
// instead of uploading again, or removes it once its request has ended. They last
// as long as this backend worker, which serves every project, so each entry keeps
// its project and only that project's passes settle it.
type Unrecorded = { projectId: string; eventId: string; file: InboundFile };
const unrecorded = new Map<string, Unrecorded>();
const unrecordedKey = (projectId: string, eventId: string, slackFileId: string) =>
  JSON.stringify([projectId, eventId, slackFileId]);
const isRecorded = (event: Inbound | undefined, file: InboundFile) =>
  !!event?.attachments?.some(({ slackFileId, fileId }) => slackFileId === file.slackFileId && fileId === file.fileId);
const maxOutcomeWrites = 3;

// Saves one file outcome. A thrown write may still have committed, so the record decides.
// A failed or conflicting write is retried against the current request at once, so an
// upload rarely depends on this worker's memory.
const recordOutcome = async (ctx: CommandContext, observed: StorageRecord, current: Inbound, next: InboundFile) => {
  const key = unrecordedKey(ctx.projectId, current.id, next.slackFileId);
  let latest: { record: StorageRecord; value: Inbound | undefined } = { record: observed, value: current };
  for (let attempt = 0; attempt < maxOutcomeWrites && latest.value; attempt++) {
    const { fileRetry: _retry, ...request } = latest.value;
    const attachments = [...(latest.value.attachments ?? []), next];
    if (await writeInbound(ctx.storage, latest.record, { ...request, attachments }).catch(() => false)) {
      unrecorded.delete(key);
      return true;
    }
    const read = await readInbound(ctx.storage, current.id).catch(() => undefined);
    if (!read) continue;
    latest = read;
    if (isRecorded(latest.value, next)) {
      unrecorded.delete(key);
      return true;
    }
    // The request ended, or another pass saved this file, so the upload is released now.
    const outcome = latest.value?.attachments?.some((file) => file.slackFileId === next.slackFileId);
    if (latest.value?.status !== "submitting" || outcome) {
      if (!next.fileId || (await release(ctx, next.fileId))) unrecorded.delete(key);
      return false;
    }
  }
  return false;
};

// Waits as long as Slack asks, then gives up on the file so the rest of the request can proceed.
const recordWait = async (
  ctx: CommandContext,
  observed: StorageRecord,
  current: Inbound,
  slackFileId: string,
  pending: Wait,
) => {
  const attempts = (current.fileRetry?.slackFileId === slackFileId ? current.fileRetry.attempts : 0) + 1;
  if (attempts >= maxFileAttempts || pending.waitMs > maxFileWaitMs)
    return recordOutcome(ctx, observed, current, { slackFileId, name: pending.name, skipped: pending.skipped });
  const delay = Math.max(pending.waitMs, 1000);
  await writeInbound(ctx.storage, observed, {
    ...current,
    fileRetry: { slackFileId, attempts, retryAt: Date.now() + delay },
  });
  return false;
};

// Prepares and saves the outcome for one file. False leaves the request for a later pass.
const prepareNext = async (
  ctx: CommandContext,
  record: StorageRecord,
  current: Inbound,
  ref: NonNullable<Inbound["files"]>[number],
  index: number,
  read: (fileId: string, maxBytes?: number) => Promise<SlackFileResult>,
) => {
  if (current.fileRetry?.slackFileId === ref.id && current.fileRetry.retryAt > Date.now()) return false;
  const prepared = current.attachments ?? [];
  const used = prepared.reduce((total, file) => total + (file.fileId ? (file.sizeBytes ?? 0) : 0), 0);
  const key = unrecordedKey(ctx.projectId, current.id, ref.id);
  const next = unrecorded.get(key)?.file ?? (await prepareFile(ctx, ref, index, used, read));
  if ("waitMs" in next) return recordWait(ctx, record, current, ref.id, next);
  if (next.fileId) unrecorded.set(key, { projectId: ctx.projectId, eventId: current.id, file: next });
  return recordOutcome(ctx, record, current, next);
};

/**
 * Turns the message's Slack files into session attachments before admission.
 * Each outcome is saved as it completes, so a retry reuses uploads instead of repeating them.
 * Returns null while the gateway is busy or Slack asked to slow down.
 */
export const prepareSlackFiles = async (
  ctx: CommandContext,
  event: Inbound,
  target: SlackTarget,
  slackFile: DeliveryTransport["slackFile"],
  allow: () => Promise<boolean>,
): Promise<InboundFile[] | null> => {
  const refs = event.files ?? [];
  if (!refs.length) return [];
  const read = async (fileId: string, maxBytes?: number): Promise<SlackFileResult> => {
    if (!slackFile) return { kind: "unavailable" };
    if (!(await allow())) return { kind: "retry" };
    return slackFile({
      target,
      eventId: event.eventId,
      fileId,
      ...(maxBytes === undefined ? {} : { maxBytes, authorize: allow }),
    });
  };
  for (const [index, ref] of refs.entries()) {
    const { record, value: current } = await readInbound(ctx.storage, event.id);
    if (current?.status !== "submitting") return null;
    if (current.attachments?.some((file) => file.slackFileId === ref.id)) continue;
    if (!(await prepareNext(ctx, record, current, ref, index, read))) return null;
  }
  const { value } = await readInbound(ctx.storage, event.id);
  const prepared = value?.attachments ?? [];
  const files = refs.map((ref) => prepared.find((file) => file.slackFileId === ref.id));
  return files.every((file) => file !== undefined) ? files : null;
};

type CleanupQueue = { schema: 1; files: { fileId: string; attempts: number; retryAt?: number }[] };
const readCleanup = async (storage: ExtensionStorageApi) => {
  const record = await storage.records.read(storage.records.id("slack-file-cleanup"));
  return { record, files: schemaValue<CleanupQueue>(record)?.files ?? [] };
};
const queued = (files: CleanupQueue["files"], fileIds: string[]): CleanupQueue => ({
  schema: 1,
  files: [
    ...files,
    ...fileIds.filter((id) => !files.some((file) => file.fileId === id)).map((fileId) => ({ fileId, attempts: 0 })),
  ],
});

/** Uploads that never reached a request. The host refuses to delete submitted attachments. */
export const unsubmittedFiles = (event: Inbound) =>
  event.requestId ? [] : (event.attachments ?? []).flatMap(({ fileId }) => (fileId ? [fileId] : []));

/**
 * Saves the request and queues its unsubmitted uploads for removal in one commit,
 * so a failed deletion is retried instead of leaking the upload.
 */
export const saveWithCleanup = async (
  storage: ExtensionStorageApi,
  observed: StorageRecord,
  next: Inbound,
  fileIds: string[],
  clearReply = false,
  // Other records removed in the same commit.
  removals: { recordId: string; expectedRevision: string; deleted: true; asset: null }[] = [],
) => {
  const request = {
    recordId: observed.recordId,
    expectedRevision: observed.revision,
    replace: next,
    ...(clearReply ? { asset: null } : {}),
  };
  if (!fileIds.length && !removals.length) return save(storage, observed, next, clearReply ? null : undefined);
  if (!fileIds.length) return commitEdits(storage, [request, ...removals]);
  let cleanup = await readCleanup(storage);
  if (!cleanup.record.exists) {
    await save(storage, cleanup.record, { schema: 1, files: [] });
    cleanup = await readCleanup(storage);
  }
  return commitEdits(storage, [
    request,
    {
      recordId: cleanup.record.recordId,
      expectedRevision: cleanup.record.revision,
      replace: queued(cleanup.files, fileIds),
    },
    ...removals,
  ]);
};

const commitEdits = async (
  storage: ExtensionStorageApi,
  edits: Parameters<ExtensionStorageApi["records"]["commitIfCurrent"]>[0]["edits"],
) => {
  const outcome = await storage.records.commitIfCurrent({ operationId: storage.ids.create(), edits });
  return outcome !== null && outcome.state !== "refused" && outcome.state !== "needs-attention";
};

// Deletes an upload, or queues it when the host cannot. False when neither worked.
const release = async (ctx: CommandContext, fileId: string) => {
  const deleted = await ctx.sessions.deleteAttachment(fileId).then(
    () => true,
    (error: unknown) => settled(error),
  );
  if (deleted) return true;
  const { record, files } = await readCleanup(ctx.storage);
  return save(ctx.storage, record, queued(files, [fileId]));
};

// Removes this project's uploads whose request ended before their outcome was saved.
// One that can be neither deleted nor queued stays in memory for the next pass.
const settleUnrecorded = async (ctx: CommandContext) => {
  for (const [key, { projectId, eventId, file }] of unrecorded) {
    if (projectId !== ctx.projectId) continue;
    const { value } = await readInbound(ctx.storage, eventId);
    if (value?.status === "submitting" && !isRecorded(value, file)) continue;
    if (!isRecorded(value, file) && file.fileId && !(await release(ctx, file.fileId))) continue;
    unrecorded.delete(key);
  }
};

// Deleted, already gone, or in use by a request: nothing is left to remove.
const settled = (error: unknown) => error instanceof Error && /already submitted|not found/i.test(error.message);

/** Deletes queued uploads. A failed deletion stays queued and is retried with backoff until it settles. */
export const removeQueuedFiles = async (ctx: CommandContext) => {
  if (unrecorded.size) await settleUnrecorded(ctx);
  for (let attempt = 0; attempt < 3; attempt++) {
    const { record, files } = await readCleanup(ctx.storage);
    const now = Date.now();
    if (!files.some((file) => (file.retryAt ?? 0) <= now)) return;
    const remaining: CleanupQueue["files"] = [];
    for (const file of files) {
      if ((file.retryAt ?? 0) > now) {
        remaining.push(file);
        continue;
      }
      await ctx.sessions.deleteAttachment(file.fileId).catch((error: unknown) => {
        if (settled(error)) return;
        const attempts = file.attempts + 1;
        remaining.push({ ...file, attempts, retryAt: now + Math.min(5000 * 2 ** attempts, maxCleanupDelayMs) });
      });
    }
    if (await save(ctx.storage, record, { schema: 1, files: remaining })) return;
  }
};
