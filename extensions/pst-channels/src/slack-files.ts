import { sessionAttachmentMimeTypesByExtension } from "@pstdio/sdk/api";
import type { CommandContext } from "@pstdio/sdk/extensions";
import { type DeliveryTransport, maxSlackFileBytes, type SlackFileResult, type SlackTarget } from "./delivery";
import { type Inbound, type InboundFile, readInbound, writeInbound } from "./inbound-store";

export const maxSlackFiles = 10;
export const maxSlackMessageFileBytes = 50 * 1024 * 1024;

const attachableExtensions = new Set<string>(Object.keys(sessionAttachmentMimeTypesByExtension));
const attachableTypes = new Set<string>(Object.values(sessionAttachmentMimeTypesByExtension));

// Mirrors the host rule: a file extension decides the type, and the MIME type is used only without one.
const attachable = (name: string, mimeType: string | null) => {
  const dot = name.lastIndexOf(".");
  if (dot > 0 && dot < name.length - 1) return attachableExtensions.has(name.slice(dot + 1).toLowerCase());
  return !!mimeType && attachableTypes.has(mimeType);
};

const skipReasons: Record<NonNullable<InboundFile["skipped"]>, string> = {
  unsupported: "unsupported file type",
  too_large: "larger than 25 MB",
  limit: "over the limit of 10 files or 50 MB per message",
  unavailable: "Slack did not provide the file",
  failed: "the upload failed",
};

export const hasSkippedFiles = (event: Pick<Inbound, "attachments"> | undefined) =>
  !!event?.attachments?.some((file) => file.skipped);

/** Names every shared file so the agent knows what it received and what was left out. */
export const slackFilesPrompt = (files: InboundFile[]) => {
  if (!files.length) return "";
  const lines = files.map(({ name, fileId, skipped }) =>
    fileId
      ? `- ${JSON.stringify(name)}: attached`
      : `- ${JSON.stringify(name)}: not attached, ${skipReasons[skipped ?? "failed"]}`,
  );
  return `\n\nFiles shared with this Slack message:\n${lines.join("\n")}`;
};

const uploadFailure = (error: unknown): NonNullable<InboundFile["skipped"]> => {
  const message = error instanceof Error ? error.message : "";
  if (/not supported/i.test(message)) return "unsupported";
  if (/maximum size/i.test(message)) return "too_large";
  return "failed";
};

const transient = (result: SlackFileResult) => result.kind === "retry" || result.kind === "rateLimited";

const prepareFile = async (
  ctx: CommandContext,
  ref: NonNullable<Inbound["files"]>[number],
  index: number,
  usedBytes: number,
  read: (fileId: string, maxBytes?: number) => Promise<SlackFileResult>,
): Promise<InboundFile | null> => {
  const skip = (name: string, skipped: NonNullable<InboundFile["skipped"]>): InboundFile => ({
    slackFileId: ref.id,
    name,
    skipped,
  });
  if (index >= maxSlackFiles) return skip(ref.name ?? ref.id, "limit");
  const info = await read(ref.id);
  if (transient(info)) return null;
  if (info.kind !== "file") return skip(ref.name ?? ref.id, "unavailable");
  if (!attachable(info.name, info.mimeType)) return skip(info.name, "unsupported");
  if (info.size > maxSlackFileBytes) return skip(info.name, "too_large");
  if (usedBytes + info.size > maxSlackMessageFileBytes) return skip(info.name, "limit");
  const download = await read(ref.id, info.size);
  if (transient(download)) return null;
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

/**
 * Turns the message's Slack files into session attachments before admission.
 * Each outcome is saved as it completes, so a retry reuses uploads instead of repeating them.
 * Returns null when the gateway is busy or Slack asked to slow down.
 */
export const prepareSlackFiles = async (
  ctx: CommandContext,
  event: Inbound,
  target: SlackTarget,
  slackFile: DeliveryTransport["slackFile"],
): Promise<InboundFile[] | null> => {
  const refs = event.files ?? [];
  if (!refs.length) return [];
  const read = (fileId: string, maxBytes?: number): Promise<SlackFileResult> =>
    slackFile
      ? slackFile({ target, fileId, ...(maxBytes === undefined ? {} : { maxBytes }) })
      : Promise.resolve({ kind: "unavailable" });
  for (const [index, ref] of refs.entries()) {
    const current = await readInbound(ctx.storage, event.id);
    if (current.value?.status !== "submitting") return null;
    const prepared = current.value.attachments ?? [];
    if (prepared.some((file) => file.slackFileId === ref.id)) continue;
    const used = prepared.reduce((total, file) => total + (file.fileId ? (file.sizeBytes ?? 0) : 0), 0);
    const next = await prepareFile(ctx, ref, index, used, read);
    if (!next) return null;
    const saved = await writeInbound(ctx.storage, current.record, {
      ...current.value,
      attachments: [...prepared, next],
    });
    if (!saved) {
      // Another writer changed the request. This upload was never recorded, so nothing else can reuse it.
      if (next.fileId) await ctx.sessions.deleteAttachment(next.fileId).catch(() => undefined);
      return null;
    }
  }
  const { value } = await readInbound(ctx.storage, event.id);
  const prepared = value?.attachments ?? [];
  const files = refs.map((ref) => prepared.find((file) => file.slackFileId === ref.id));
  return files.every((file) => file !== undefined) ? files : null;
};

/** Removes uploads that never reached a request. The host refuses to delete submitted attachments. */
export const removeUnsubmittedFiles = async (ctx: CommandContext, event: Inbound) => {
  if (event.requestId) return;
  for (const file of event.attachments ?? []) {
    if (file.fileId) await ctx.sessions.deleteAttachment(file.fileId).catch(() => undefined);
  }
};
