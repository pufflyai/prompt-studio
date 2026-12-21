import { type CommandContext, eventRef } from "@pstdio/sdk/extensions";
import type { Delivery } from "./delivery";
import { readDelivery, readDeliveryText, save, stageDeliveryPayload } from "./store";

const posted = eventRef<{
  sessionId: string;
  requestId: string;
  runId: string;
  agentId?: string;
  deviceId: string;
  postId: string;
  channelName: string;
  text: string;
  createdAt: number;
}>({ extensionId: "pstdio.channels", id: "posted" });

// The delivery and the obligation to mirror it are one write. Replaying a hook
// after a crash is safe because Supervisor stores the Slack post ID.
export async function mirrorDelivery(ctx: CommandContext, delivery: Delivery) {
  const { post, grantSubject: subject, id, createdAt } = delivery;
  if (delivery.status !== "delivered" || !delivery.mirrorPending || !post || subject?.kind !== "session-request")
    return;
  const { deviceId, sessionId, requestId } = subject;
  const text = await readDeliveryText(ctx.storage, delivery);
  const result = await ctx.events.emit(posted, {
    sessionId,
    requestId,
    deviceId,
    runId: delivery.grantId,
    ...(post.agentId ? { agentId: post.agentId } : {}),
    postId: id,
    text,
    channelName: post.channelName,
    createdAt,
  });
  if (result.diagnostics?.some((d) => d.extensionId === "pstdio.agents") || (post.agentId && !result.delivered)) return;
  const { record, value } = await readDelivery(ctx.storage, id);
  if (!value?.mirrorPending || value.status !== "delivered") return;
  // Keep the text for history and the digest for replay without retaining the uploaded bytes.
  const asset = value.replyFiles ? await stageDeliveryPayload(ctx.storage, text) : undefined;
  await save(
    ctx.storage,
    record,
    { ...value, ...(asset ? { filesReleased: true } : {}), mirrorPending: false, revision: value.revision + 1 },
    asset,
  );
}

export async function recoverMirrors(ctx: CommandContext, cursor?: string) {
  const page = await ctx.storage.records.query({
    index: "deliveries",
    where: { field: "mirrorPending", op: "eq", value: true },
    fields: ["id"],
    limit: 20,
    cursor,
  });
  for (const row of page.records) {
    const { value } = await readDelivery(ctx.storage, String(row.fields.id));
    if (value) await mirrorDelivery(ctx, value).catch(() => undefined);
  }
  return page.cursor ?? undefined;
}
