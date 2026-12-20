import { type CommandContext, defineCommand, l10n, params } from "@pstdio/sdk/extensions";
import { channelError, requireTaskAuthority } from "./authorization";
import type { ReplyFile } from "./contracts";
import type { Delivery } from "./delivery";
import { allowsInbound, type Inbound, readBinding, readInbound } from "./inbound-store";
import { replySegmentId } from "./reply-segments";
import { ownerOf } from "./request-owner";
import { currentDelivery, readConnection, save, stageDelivery, stageDeliveryPayload } from "./store";

export const replyId = (event: Inbound) => `slack-reply-${event.id}-${event.generation}`;
export const draftReply = async (ctx: CommandContext, event: Inbound) => {
  const { record } = await readInbound(ctx.storage, event.id);
  if (!record.asset) throw refused();
  const bytes = await new Response(await ctx.storage.assets.read(record.asset)).arrayBuffer();
  if (Bun.CryptoHasher.hash("sha256", bytes, "hex") !== event.customReplyDigest) throw refused();
  const text = new TextDecoder().decode(bytes);
  if (!event.replyFiles) return { message: text, files: undefined };
  return JSON.parse(text) as { message?: string; files: ReplyFile[] };
};
/** Stage a reply to the request's thread. `linksRewritten` marks a segment of an already rewritten reply. */
export const replyDelivery = (
  ctx: CommandContext,
  event: Inbound,
  id: string,
  text: string,
  linksRewritten = false,
  replyFiles = false,
): Promise<Delivery> =>
  stageDelivery(
    ctx.storage,
    {
      id,
      revision: 1,
      destination: event.channelId,
      target: {
        teamId: event.teamId,
        channelId: event.channelId,
        threadTs: event.threadTs,
        botUserId: event.botUserId,
        generation: event.generation,
      },
      grantId: `slack-binding:${event.channelId}:${event.generation}`,
      status: "queued",
      attempts: 0,
      receipt: null,
      error: null,
      retryAt: null,
      createdAt: Date.now(),
      ...(replyFiles ? { replyFiles: true as const } : {}),
      ...(linksRewritten ? { linksRewritten: true as const } : {}),
    },
    text,
  );

const refused = () => channelError("access_denied", "Only the current Slack request can answer its original thread.");

// Use the normal final reply slot. The worker waits for successful completion,
// revalidates the binding and audience, and delivers this instead of the model's final text.
export const reply = defineCommand({
  id: "reply",
  cli: true,
  title: l10n("send.reply", "Reply to the current Slack thread"),
  params: {
    message: params.markdown({ label: l10n("send.message", "Message") }),
    files: params.json<string[]>(),
  },
  async run(ctx, { message, files }) {
    const { subject, deviceId } = requireTaskAuthority(ctx);
    if (subject.kind !== "session-request" || subject.deviceId !== deviceId) throw refused();

    // Messages that joined the request have no reply of their own; the message that started it answers.
    const { record, value: event } = await ownerOf(ctx.storage, subject.requestId, { sessionId: subject.sessionId });
    const { value: connection } = await readConnection(ctx.storage, event?.teamId);
    if (!connection?.desired || connection.deviceId !== deviceId || !connection.inboundAppId) throw refused();
    if (
      !event ||
      !currentDelivery(connection, event.connectionGeneration) ||
      event.status !== "submitted" ||
      event.requestId !== subject.requestId ||
      event.sessionId !== subject.sessionId ||
      event.appId !== connection.inboundAppId ||
      event.teamId !== connection.teamId
    )
      throw refused();
    const { value: binding } = await readBinding(ctx.storage, event.channelId);
    if (
      !binding ||
      (binding.replyMode && !files) ||
      binding.generation !== event.generation ||
      binding.workspaceId !== connection.workspaceId ||
      !allowsInbound(binding, event)
    )
      throw refused();
    const payload = await replyPayload(ctx, event, message, files);
    const customReplyDigest = Bun.CryptoHasher.hash("sha256", payload, "hex");
    if (event.customReplyDigest && (customReplyDigest !== event.customReplyDigest || !!event.replyFiles !== !!files))
      throw new Error("A different reply is already pending.");
    // The durable submission already holds the original prompt. Reuse its
    // inbox asset for the draft until completion, cancellation or revocation.
    if (!event.customReplyDigest) {
      const asset = await stageDeliveryPayload(ctx.storage, payload);
      if (
        !(await save(
          ctx.storage,
          record,
          { ...event, customReplyDigest, ...(files ? { replyFiles: true as const } : {}) },
          asset,
        ))
      )
        throw refused();
    }
    const id = binding.replyMode ? replySegmentId(event.conversationId, subject.requestId, 0) : replyId(event);
    return { id, status: "pending" };
  },
});

const snapshotFiles = async (ctx: CommandContext, event: Inbound, paths: string[]) => {
  if (event.teamId.startsWith("@") || !ctx.workspaceFiles) throw refused();
  if (!Array.isArray(paths) || !paths.length || paths.length > 10) throw new Error("Choose 1 to 10 workspace files.");
  const files: ReplyFile[] = [];
  let remaining = 10 * 1024 * 1024;
  for (const path of paths) {
    if (
      typeof path !== "string" ||
      /[\\:\p{C}]/u.test(path) ||
      path.split("/").some((part) => !part || part === ".." || part === ".")
    )
      throw new Error("Use workspace-relative file paths.");
    const name = path.split("/").at(-1)!;
    if (name.length > 120 || !name.trim()) throw new Error("Use file names up to 120 characters.");
    await checkSize(ctx, path, remaining);
    const bytes = await ctx.workspaceFiles.readBytes(path);
    remaining -= bytes.byteLength;
    if (!bytes.byteLength || remaining < 0) throw new Error("Choose nonempty files up to 10 MiB combined.");
    files.push({ name, data: Buffer.from(bytes).toString("base64") });
  }
  return files;
};

const replyPayload = async (ctx: CommandContext, event: Inbound, message?: string, files?: string[]) => {
  if ((!files || message !== undefined) && (!message?.trim() || message.length > 3000))
    throw new Error("Enter a Slack message with at most 3,000 characters.");
  return files === undefined ? message! : JSON.stringify({ message, files: await snapshotFiles(ctx, event, files) });
};

// Check metadata before allocating and the actual bytes after reading in case the file changed.
const checkSize = async (ctx: CommandContext, path: string, remaining: number) => {
  if (!ctx.workspaceId) throw refused();
  const parent = path.split("/").slice(0, -1).join("/");
  // A sibling may prevent directory listing even though the requested file is readable.
  const page = await ctx.workspaces.listFiles(ctx.workspaceId, { path: parent }).catch(() => undefined);
  let size = page?.entries.find((entry) => entry.path === path && entry.type === "file")?.size;
  if (size === undefined && (!page || page.truncated)) {
    // The host bounds this literal lookup to 1 MiB. A mount glob would also walk unrelated directories.
    size = (await ctx.workspaces.readFile(ctx.workspaceId, path)).size;
  }
  if (!size || size > remaining) throw new Error("Choose available, nonempty workspace files up to 10 MiB combined.");
};
