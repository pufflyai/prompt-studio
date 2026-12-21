import { setTimeout as sleep } from "node:timers/promises";
import type { WebClient } from "@slack/web-api";
import type { ReplyFile } from "./contracts";
import { type PostResult, slackMessageId } from "./delivery";
import { fileFailure, uploadFailure } from "./slack-errors";
import { slackFileId } from "./slack-ingress";

export const validUploads = (files: unknown): files is ReplyFile[] => {
  if (!Array.isArray(files) || !files.length || files.length > 10) return false;
  let remaining = 10 * 1024 * 1024;
  for (const file of files) {
    if (
      !file ||
      typeof file.name !== "string" ||
      !file.name.trim() ||
      file.name.length > 120 ||
      /[\\/\p{C}]/u.test(file.name) ||
      typeof file.data !== "string" ||
      !file.data
    )
      return false;
    remaining -= Buffer.byteLength(file.data, "base64");
    if (remaining < 0 || Buffer.from(file.data, "base64").toString("base64") !== file.data) return false;
  }
  return true;
};

// Only completion shares files. A lost response before that point can safely retry the entire batch.
export const uploadReply = async (
  client: WebClient,
  access: { origin: string; timeoutMs: number },
  uploads: ReplyFile[],
  channel: string,
  thread: string | undefined,
  comment: string,
  check: () => Promise<PostResult | undefined>,
): Promise<PostResult> => {
  const files: { id: string; title: string }[] = [];
  const signal = AbortSignal.timeout(access.timeoutMs);
  try {
    for (const { name, data } of uploads) {
      const body = Buffer.from(data, "base64");
      const { file_id: id, upload_url: url } = await client.files.getUploadURLExternal({
        filename: name,
        length: body.length,
      });
      if (!id || !slackFileId.test(id) || !url || !URL.canParse(url) || new URL(url).origin !== access.origin)
        return { kind: "rejected" };
      const response = await fetch(url, {
        method: "POST",
        body,
        redirect: "manual",
        signal,
        headers: { "content-type": "application/octet-stream" },
      });
      await response.body?.cancel();
      if (response.status === 429 || response.status === 408 || response.status >= 500) {
        const after = Number(response.headers.get("retry-after"));
        return { kind: "rateLimited", retryAfterMs: Number.isSafeInteger(after) && after > 0 ? after * 1000 : 0 };
      }
      if (response.status !== 200) return { kind: "rejected" };
      files.push({ id, title: name });
    }
  } catch (error) {
    const failure = uploadFailure(error);
    return failure.kind === "uncertain" ? { kind: "rateLimited", retryAfterMs: 0 } : failure;
  }
  const unavailable = await check();
  if (unavailable) return unavailable;
  try {
    const result = await client.files.completeUploadExternal({
      files: [files[0]!, ...files.slice(1)],
      channel_id: channel,
      ...(thread ? { thread_ts: thread } : {}),
      blocks: [{ type: "markdown", text: comment }],
    });
    return confirmedReceipt(client, channel, thread, files, result.files);
  } catch (error) {
    return uploadFailure(error);
  }
};

function confirmedReceipt(
  client: WebClient,
  channel: string,
  thread: string | undefined,
  files: { id: string }[],
  confirmed: Awaited<ReturnType<WebClient["files"]["completeUploadExternal"]>>["files"],
): PostResult | Promise<PostResult> {
  // Slack returns file IDs instead of a chat timestamp. Keep the first as the batch receipt.
  if (!files.every(({ id }) => confirmed?.some((file) => file.id === id))) return { kind: "uncertain" };
  const file = files[0]!.id;
  if (!thread) return uploadReceipt(client, channel, file);
  const completed = confirmed?.find((item) => item.id === file);
  return threadReceipt(client, file, channel, thread, completed?.shares);
}

type Shares = NonNullable<Awaited<ReturnType<WebClient["files"]["info"]>>["file"]>["shares"];

function shareTimestamp(shares: Shares, channel: string, thread: string) {
  const matches = (shares?.private?.[channel] ?? shares?.public?.[channel] ?? []).filter(
    (share) => share.thread_ts === thread,
  );
  const ts = matches.length === 1 && matches[0]?.ts;
  return ts && slackMessageId.test(ts) ? ts : undefined;
}

// A reaction needs the share timestamp. Missing metadata must never undo a confirmed delivery.
async function threadReceipt(
  client: WebClient,
  file: string,
  channel: string,
  thread: string,
  shares: Shares,
): Promise<PostResult> {
  const receipt = { kind: "delivered" as const, messageId: file };
  try {
    const ts = shareTimestamp(shares, channel, thread);
    if (ts) return { ...receipt, uploadTs: ts };
    const info = await Promise.race([client.files.info({ file }), sleep(1500, undefined, { ref: false })]);
    if (info?.file?.id !== file) return receipt;
    const uploadTs = shareTimestamp(info.file.shares, channel, thread);
    return uploadTs ? { ...receipt, uploadTs } : receipt;
  } catch {
    return receipt;
  }
}

// A Supervisor root can start a conversation. Retry only the metadata lookup
// while Slack indexes the share. Never send the confirmed upload again.
async function uploadReceipt(client: WebClient, channel: string, file: string): Promise<PostResult> {
  let retryAfter = 0;
  let budget = 3000;
  for (const backoff of [0, 250, 1000]) {
    const delay = Math.max(backoff, retryAfter);
    if (delay > budget) break;
    budget -= delay;
    if (delay) await sleep(delay);
    retryAfter = 0;
    try {
      const info = await client.files.info({ file });
      if (info.file?.id !== file) continue;
      const shares = info.file.shares;
      const ts = (shares?.private?.[channel] ?? shares?.public?.[channel])?.[0]?.ts;
      if (ts && slackMessageId.test(ts)) return { kind: "delivered", messageId: ts };
    } catch (error) {
      const result = fileFailure(error);
      if (result.kind === "rateLimited") retryAfter = result.retryAfterMs;
      else if (result.kind !== "retry") break;
    }
  }
  // Manual confirmation supplies the root timestamp if Slack never returned it.
  return { kind: "uncertain" };
}
