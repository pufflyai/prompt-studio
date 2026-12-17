import { type CommandContext, defineCommand, l10n, params } from "@pstdio/sdk/extensions";
import { channelError, requireTaskAuthority } from "./authorization";
import type { Delivery } from "./delivery";
import { allowsInbound, type Inbound, readBinding, readInbound } from "./inbound-store";
import { readConnection, save, stageDelivery, stageDeliveryPayload } from "./store";

export const replyId = (event: Inbound) => `slack-reply-${event.id}-${event.generation}`;
export const draftReply = async (ctx: CommandContext, event: Inbound) => {
  const { record } = await readInbound(ctx.storage, event.id);
  if (!record.asset) throw refused();
  const bytes = await new Response(await ctx.storage.assets.read(record.asset)).arrayBuffer();
  if (Bun.CryptoHasher.hash("sha256", bytes, "hex") !== event.customReplyDigest) throw refused();
  return new TextDecoder().decode(bytes);
};
/** Stage a reply to the request's thread. `linksRewritten` marks a segment of an already rewritten reply. */
export const replyDelivery = (
  ctx: CommandContext,
  event: Inbound,
  id: string,
  text: string,
  linksRewritten = false,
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
  params: { message: params.markdown({ required: true, label: l10n("send.message", "Message") }) },
  async run(ctx, { message }) {
    const { subject, deviceId } = requireTaskAuthority(ctx);
    if (subject.kind !== "session-request" || subject.deviceId !== deviceId) throw refused();
    const { value: connection } = await readConnection(ctx.storage);
    if (!connection?.desired || connection.deviceId !== deviceId || !connection.inboundAppId) throw refused();
    const { records } = await ctx.storage.records.query({
      index: "slack-inbox",
      where: {
        all: [
          { field: "status", op: "eq", value: "submitted" },
          { field: "sessionId", op: "eq", value: subject.sessionId },
          { field: "requestId", op: "eq", value: subject.requestId },
        ],
      },
      fields: ["id"],
      limit: 2,
    });
    if (records.length !== 1) throw refused();
    const { record, value: event } = await readInbound(ctx.storage, String(records[0]!.fields.id));
    if (
      !event ||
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
      binding.replyMode ||
      binding.generation !== event.generation ||
      binding.workspaceId !== connection.workspaceId ||
      !allowsInbound(binding, event)
    )
      throw refused();
    if (!message.trim() || message.length > 3000)
      throw new Error("Enter a Slack message with at most 3,000 characters.");
    const customReplyDigest = Bun.CryptoHasher.hash("sha256", message, "hex");
    if (event.customReplyDigest && customReplyDigest !== event.customReplyDigest)
      throw new Error("A different reply is already pending.");
    // The durable submission already holds the original prompt. Reuse its
    // inbox asset for the draft until completion, cancellation or revocation.
    if (!event.customReplyDigest) {
      const asset = await stageDeliveryPayload(ctx.storage, message);
      if (!(await save(ctx.storage, record, { ...event, customReplyDigest }, asset))) throw refused();
    }
    return { id: replyId(event), status: "pending" };
  },
});
