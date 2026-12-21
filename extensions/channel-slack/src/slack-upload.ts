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

type Shares = NonNullable<Awaited<ReturnType<WebClient["files"]["info"]>>["file"]>["shares"];

function threadTimestamps(batch: Shares[], channel: string, thread: string) {
  const matches = new Set<string>();
  for (const shares of batch) {
    for (const entries of [shares?.private?.[channel], shares?.public?.[channel]]) {
      if (!Array.isArray(entries)) continue;
      for (const share of entries) {
        if (share?.thread_ts === thread && typeof share.ts === "string" && slackMessageId.test(share.ts))
          matches.add(share.ts);
      }
    }
  }
  return matches;
}

async function confirmedReceipt(
  client: WebClient,
  channel: string,
  thread: string | undefined,
  files: { id: string }[],
  confirmed: Awaited<ReturnType<WebClient["files"]["completeUploadExternal"]>>["files"],
): Promise<PostResult> {
  if (!files.every(({ id }) => confirmed?.some((file) => file.id === id))) return { kind: "uncertain" };
  const file = files[0]!.id;
  if (!thread) {
    // A Supervisor root needs a timestamp for future replies. Allow manual confirmation if missing.
    const ts = await lookupShare(client, channel, [file]);
    return ts ? { kind: "delivered", messageId: ts } : { kind: "uncertain" };
  }
  // The first file confirms delivery. Reactions also need an unambiguous timestamp in this thread.
  const receipt = { kind: "delivered" as const, messageId: file };
  const batch = confirmed?.filter((item) => files.some(({ id }) => id === item.id)).map((item) => item.shares) ?? [];
  const matches = threadTimestamps(batch, channel, thread);
  if (matches.size > 1) return receipt;
  const uploadTs =
    [...matches][0] ??
    (await lookupShare(
      client,
      channel,
      files.map(({ id }) => id),
      thread,
    ));
  return uploadTs ? { ...receipt, uploadTs } : receipt;
}

// A missing timestamp may appear on a later pass. Conflicting timestamps or
// incomplete reads cannot authorize a reaction.
async function readShare(client: WebClient, channel: string, ids: string[], deadline: number, thread?: string) {
  const batch: Shares[] = [];
  for (const file of ids) {
    const remaining = deadline - performance.now();
    if (remaining <= 0) return null;
    const request = client.files.info({ file });
    const info = thread ? await Promise.race([request, sleep(remaining, undefined, { ref: false })]) : await request;
    if (!info) return null;
    if (info.file?.id !== file) return;
    batch.push(info.file.shares);
  }
  if (thread) {
    const matches = threadTimestamps(batch, channel, thread);
    if (matches.size > 1) return null;
    return [...matches][0];
  }
  const shares = batch[0];
  const ts = (shares?.private?.[channel] ?? shares?.public?.[channel])?.[0]?.ts;
  return ts && slackMessageId.test(ts) ? ts : undefined;
}

// Retry only the metadata lookup while Slack indexes the share. Keep optional
// reaction metadata within three seconds even when a request stalls.
async function lookupShare(client: WebClient, channel: string, ids: string[], thread?: string) {
  let retryAfter = 0;
  let budget = 3000;
  const deadline = thread ? performance.now() + budget : Number.POSITIVE_INFINITY;
  for (const backoff of [0, 250, 1000]) {
    const delay = Math.max(backoff, retryAfter);
    if (delay > Math.min(budget, deadline - performance.now())) break;
    budget -= delay;
    if (delay) await sleep(delay);
    retryAfter = 0;
    try {
      const ts = await readShare(client, channel, ids, deadline, thread);
      if (ts !== undefined) return ts;
    } catch (error) {
      const result = fileFailure(error);
      if (result.kind === "rateLimited") retryAfter = result.retryAfterMs;
      else if (result.kind !== "retry") break;
    }
  }
}
