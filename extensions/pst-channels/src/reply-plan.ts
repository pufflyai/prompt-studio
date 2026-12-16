import type { CommandContext, SessionSubmissionReceipt } from "@pstdio/sdk/extensions";
import { resolveAgentRequest } from "./agent-target";
import { type DeliveryAuthorization, type DeliveryTransport, recoverDelivery } from "./delivery";
import { setInboundStatus } from "./inbound-status";
import type { Binding, Inbound } from "./inbound-store";
import { limitOpening, readOpening } from "./plan-opening";
import { dispatchReply, type FinalReply, finalReplyStarted } from "./reply-delivery";
import { type Connection, deliveryJournal, readDeliveryText, save, schemaValue } from "./store";
import { replyDelivery } from "./task-reply";
import { isDirected, readFinal } from "./thread-reply";

export const planOpening =
  "If you will act on this message, first write one or two sentences saying what you will do, before you use any tools. Prompt Studio posts them to Slack right away, and your final answer follows as a new reply.\n";
export const planStoppedNote =
  "_This request stopped before it finished. Some steps in the plan above may not have been done. Check the session before repeating work._";

const digestOf = (value: unknown) => Bun.CryptoHasher.hash("sha256", JSON.stringify(value), "hex");
export const planStepIds = (event: Inbound, requestId: string) => ({
  plan: digestOf([event.conversationId, requestId, "plan"]),
  stoppedNote: digestOf([event.conversationId, requestId, "plan-stopped-note"]),
});

/** Requests that may post an opening plan before they finish. */
export const planStatuses = new Set<SessionSubmissionReceipt["status"]>(["running", "awaiting-input"]);

/**
 * Settles the early plan before the answer or a failure is delivered. A plan that has not reached
 * Slack is withdrawn so it can never arrive after the answer. Returns whether Slack may show it, or
 * "pending" while another attempt is still sending it.
 */
const settleEarlyPlan = async (ctx: CommandContext, event: Inbound, requestId: string, running: Connection) => {
  const journal = deliveryJournal(ctx.storage);
  const id = planStepIds(event, requestId).plan;
  let plan = await journal.read(id);
  if (!plan) return false;
  if (plan.status === "sending" && plan.workerId !== running.runId) {
    plan = (await recoverDelivery(journal, id, plan)) ?? plan;
  }
  if (plan.status === "sending") return "pending";
  if (plan.status === "queued" || (plan.status === "failed" && plan.retryAt !== null)) {
    const withdrawn = { ...plan, status: "abandoned" as const, error: "superseded", retryAt: null };
    return (await journal.save(plan, { ...withdrawn, revision: plan.revision + 1 })) ? false : "pending";
  }
  // A delivered or uncertain plan may show in Slack, and so may an abandoned uncertain one.
  // A rejected, denied or withdrawn plan never reached it.
  return (
    plan.status === "delivered" ||
    plan.status === "uncertain" ||
    (plan.status === "abandoned" && plan.error !== "superseded")
  );
};

const planSkipped = (ctx: CommandContext, id: string) => ctx.storage.records.id(`reply-plan-skipped/${id}`);
// The whole opening, which Slack may show shortened. The answer must not repeat any of it.
const planOpeningText = (ctx: CommandContext, id: string) => ctx.storage.records.id(`reply-plan-text/${id}`);

// Posts the agent's opening explanation while its request is still running. Every write rechecks
// the binding and that the same request is still active, so a finished request never gets a late plan.
export const sendEarlyPlan = async (
  ctx: CommandContext,
  event: Inbound,
  binding: Binding,
  receipt: SessionSubmissionReceipt,
  running: Connection,
  transport: DeliveryTransport,
  permit: () => Promise<DeliveryAuthorization>,
) => {
  const authorize = async (): Promise<DeliveryAuthorization> => {
    const allowed = await permit();
    if (allowed !== true) return allowed;
    const current = await resolveAgentRequest(ctx, event, binding, "read");
    if (!current) return "pending";
    return current.requestId === receipt.requestId && planStatuses.has(current.status) ? permit() : false;
  };
  if (!planStatuses.has(receipt.status)) return;
  const id = planStepIds(event, receipt.requestId).plan;
  let plan = await deliveryJournal(ctx.storage).read(id);
  if (!plan) {
    const skipped = await ctx.storage.records.read(planSkipped(ctx, id));
    if (schemaValue(skipped)) return;
    const { messages } = await ctx.sessions.getConversation(receipt.sessionId);
    // The conversation lists prompts waiting in the queue after its history. They have not started yet.
    const queued = `queued-prompt-${receipt.sessionId}-`;
    const started = messages.filter((message) => !message.id.startsWith(queued));
    const text = await readOpening(ctx, id, receipt, started, await isDirected(ctx, event));
    if (text === null) {
      await save(ctx.storage, skipped, { schema: 1 });
      return;
    }
    if (!text || (await authorize()) !== true) return;
    const opening = await ctx.storage.records.read(planOpeningText(ctx, id));
    await save(ctx.storage, opening, { schema: 1, text });
    plan = await replyDelivery(ctx, event, id, limitOpening(text));
  }
  await dispatchReply(ctx, plan, running, transport, authorize);
};

// Tells the thread that a request with a plan above stopped. Returns false while the note still
// needs another attempt. A note Slack refuses fails the event with its own problem.
const noteStoppedRequest = async (
  ctx: CommandContext,
  event: Inbound,
  requestId: string,
  running: Connection,
  transport: DeliveryTransport,
  authorize: () => Promise<DeliveryAuthorization>,
) => {
  const id = planStepIds(event, requestId).stoppedNote;
  const note = (await deliveryJournal(ctx.storage).read(id)) ?? (await replyDelivery(ctx, event, id, planStoppedNote));
  const result = await dispatchReply(ctx, note, running, transport, authorize);
  if (result?.status === "delivered") return true;
  if (result?.status === "uncertain") {
    await setInboundStatus(ctx, event, "uncertain", "delivery_uncertain", id);
    return false;
  }
  if (result?.status === "abandoned" || (result?.status === "failed" && result.retryAt === null)) {
    await setInboundStatus(ctx, event, "failed", "plan_note_failed");
  }
  return false;
};

/**
 * Settles the early plan of a request that failed, was cancelled or lost its session. A plan Slack
 * may show gets a stopped note below it. Returns false while the event must wait.
 */
export const closeEarlyPlan = async (
  ctx: CommandContext,
  event: Inbound,
  requestId: string,
  running: Connection,
  transport: DeliveryTransport,
  authorize: () => Promise<DeliveryAuthorization>,
) => {
  // An answer already on its way needs no note.
  if (await finalReplyStarted(ctx, event, requestId)) return true;
  const shown = await settleEarlyPlan(ctx, event, requestId, running);
  if (shown === "pending") return false;
  if (!shown) return true;
  return noteStoppedRequest(ctx, event, requestId, running, transport, authorize);
};

/**
 * Settles the early plan before the final answer posts below it. A completed request without an
 * answer gets a stopped note instead. Returns true when the event is handled or must wait, or else
 * the plan text the answer must not repeat.
 */
export const answerEarlyPlan = async ({ ctx, event, receipt, running, transport, authorize }: FinalReply) => {
  // A retry must strip the same plan text, so the answer it reads matches the one it started.
  const started = await finalReplyStarted(ctx, event, receipt.requestId);
  const shown = await settleEarlyPlan(ctx, event, receipt.requestId, running);
  if (shown === "pending") return true;
  if (!shown) return;
  const id = planStepIds(event, receipt.requestId).plan;
  const opening = schemaValue<{ schema: 1; text: string }>(await ctx.storage.records.read(planOpeningText(ctx, id)));
  const plan = await deliveryJournal(ctx.storage).read(id);
  const posted = opening?.text ?? (plan ? await readDeliveryText(ctx.storage, plan) : undefined);
  // A reply drafted with the reply command is the answer, whatever the transcript says.
  if (started || event.customReplyDigest) return posted;
  const text = await readFinal(
    ctx,
    event,
    receipt,
    undefined,
    async (status, diagnostic) => {
      if (status === "completed") return setInboundStatus(ctx, event, status, diagnostic);
      if (await noteStoppedRequest(ctx, event, receipt.requestId, running, transport, authorize))
        await setInboundStatus(ctx, event, status, diagnostic);
    },
    posted,
  );
  return text ? posted : true;
};
