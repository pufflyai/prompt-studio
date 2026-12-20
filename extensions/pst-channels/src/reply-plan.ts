import type { CommandContext, SessionSubmissionReceipt } from "@pstdio/sdk/extensions";
import { readAgentRequest } from "./agent-target";
import { readAnswerDecision, saveAnswerDecision } from "./answer-decision";
import {
  type Delivery,
  type DeliveryAuthorization,
  type DeliveryTransport,
  recoverDelivery,
  sendingInterrupted,
} from "./delivery";
import { maxSlackMessageLength } from "./gateway-protocol";
import { setInboundStatus } from "./inbound-status";
import type { Binding, Inbound } from "./inbound-store";
import {
  type ConversationMessages,
  completedWithTool,
  limitOpening,
  openingMessage,
  openingText,
  planSkipped,
  planStepIds,
  readOpening,
  separateStep,
  workedAfterOpening,
} from "./plan-opening";
import { waitingForPosts } from "./post";
import { dispatchReply, type FinalReply, finalReplyComplete, firstReplyDelivery, replyState } from "./reply-delivery";
import { finalMessage, finalSlackText, maxSlackReplyLength } from "./reply-segments";
import { maxSlackStreamLength } from "./reply-stream";
import { type Connection, deliveryJournal, readDeliveryText, save, schemaValue } from "./store";
import { draftReply, replyDelivery } from "./task-reply";
import { readFinal, withoutPlan } from "./thread-reply";

export const planOpening =
  "If you will act on this message, first write one or two sentences saying what you will do, before you use any tools. Prompt Studio posts them to Slack right away, and your final answer follows as a new reply.\n";
export const planStoppedNote =
  "_This request stopped before it finished. Some steps in the plan above may not have been done. Check the session before repeating work._";

export { planStepIds } from "./plan-opening";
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
  if (sendingInterrupted(plan, running.runId ?? undefined)) {
    plan = (await recoverDelivery(journal, id, plan)) ?? plan;
  }
  if (plan.status === "sending") return "pending";
  if (plan.status === "queued" || (plan.status === "failed" && plan.retryAt !== null)) {
    const withdrawn = { ...plan, status: "abandoned" as const, error: "superseded", retryAt: null };
    return (await journal.save(plan, { ...withdrawn, revision: plan.revision + 1 })) ? false : "pending";
  }
  return planMayBeVisible(plan);
};

export const planMayBeVisible = (plan: Delivery) => {
  // A delivered or uncertain plan may show in Slack, and so may an abandoned uncertain one.
  // A rejected, denied or withdrawn plan never reached it.
  return (
    plan.status === "delivered" ||
    plan.status === "uncertain" ||
    (plan.status === "abandoned" && plan.error !== "superseded")
  );
};

// The message the plan came from, so a later transcript without request metadata still finds it.
const planMessage = (ctx: CommandContext, id: string) => ctx.storage.records.id(`reply-plan-message/${id}`);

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
    const current = binding.agentTarget
      ? await readAgentRequest(ctx, event, binding)
      : await ctx.sessions.submissions.get({ key: receipt.key });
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
    const text = await readOpening(ctx, id, receipt, started);
    if (text === null) {
      await save(ctx.storage, skipped, { schema: 1 });
      return;
    }
    if (!text || (await authorize()) !== true) return;
    const opener = openingMessage(receipt.requestId, started, receipt.assistantMessageIds);
    // A settled sentence may be the caption. Wait for more work to distinguish a plan
    // from a direct answer that still needs to be shared with its staged files.
    if (event.replyFiles && opener && !workedAfterOpening(opener, started)) return;
    if (opener)
      // The opening can grow after it settled. Only the text posted here counts as the plan.
      await save(ctx.storage, await ctx.storage.records.read(planMessage(ctx, id)), {
        schema: 1,
        messageId: opener.id,
        length: text.length,
      });
    plan = await replyDelivery(ctx, event, id, limitOpening(text));
  }
  // The request is still working, so the plan leaves the eyes reaction in place.
  await dispatchReply({ ...ctx, clearReaction: undefined }, event, plan, running, transport, authorize);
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
  const result = await dispatchReply(ctx, event, note, running, transport, authorize);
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

// Withdraws a write that has not reached Slack, so it never arrives later. False if it changed meanwhile.
const withdraw = async (ctx: CommandContext, delivery: Delivery) =>
  !!(await deliveryJournal(ctx.storage).save(delivery, {
    ...delivery,
    status: "abandoned",
    error: "superseded",
    retryAt: null,
    revision: delivery.revision + 1,
  }));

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
  const answer = await firstReplyDelivery(ctx, event, requestId);
  const state = replyState(answer);
  // A whole answer needs no note. Part of one is followed by the note, since nothing sends the rest.
  const { decided } = await readAnswerDecision(ctx.storage, event, requestId);
  if (state === "shown" && (await finalReplyComplete(ctx, event, requestId, decided?.answer))) return true;
  // Nothing retries an answer once its session is gone, so it gives way to the note.
  if (answer && state === "waiting" && !(await withdraw(ctx, answer))) return false;
  const shown = await settleEarlyPlan(ctx, event, requestId, running);
  if (shown === "pending") return false;
  if (!shown) return true;
  return noteStoppedRequest(ctx, event, requestId, running, transport, authorize);
};

/**
 * Settles the early plan before the final answer posts below it. A completed request without an
 * answer gets a stopped note instead. Returns true when the event is handled or must wait, or else
 * the answer to send, without the plan Slack already shows.
 */
export const answerEarlyPlan = async (reply: FinalReply) => {
  const { ctx, event, receipt, running, transport, authorize } = reply;
  const planId = planStepIds(event, receipt.requestId).plan;
  // An empty answer means the request was found to end without one. Retries keep that outcome.
  const { record, decided } = await readAnswerDecision(ctx.storage, event, receipt.requestId);
  const stop = async (diagnostic: string) => {
    if (await noteStoppedRequest(ctx, event, receipt.requestId, running, transport, authorize))
      await setInboundStatus(ctx, event, "failed", diagnostic);
  };
  if (decided?.answer) return decided;
  if (decided) {
    await stop(decided.diagnostic ?? "missing_reply");
    return true;
  }
  // An answer journaled without a decision began before any plan could show.
  if (await firstReplyDelivery(ctx, event, receipt.requestId)) return;
  const prepared = await prepareAnswer(reply, planId);
  if (!prepared) return true;
  const { messages, shown } = prepared;
  // A reply drafted with the reply command is the answer, whatever the transcript says.
  const draft = await settleDraft(ctx, event, planId);
  if (draft !== "transcript") return draft;
  const { sameMessage, worked, planOnly, opening, separate, continuation } = await openingShape(
    ctx,
    planId,
    receipt,
    messages,
  );
  // Every format and retry sends the answer read from this one transcript.
  const decide = async (answer: string | undefined) =>
    !answer || !(await saveAnswerDecision(ctx.storage, record, answer)) ? true : { answer };
  // Long enough for every reply format, and small enough to keep.
  const limit = Math.max(maxSlackReplyLength, maxSlackStreamLength);
  if (!shown) {
    // An opening the agent worked past is not an answer, even when Slack never showed it as a plan.
    if (!(planOnly && worked)) return decide(await readFinal(ctx, event, receipt, { limit, messages }));
    await setInboundStatus(ctx, event, "failed", "missing_reply");
    return true;
  }
  const plan = await deliveryJournal(ctx.storage).read(planId);
  const planText = plan ? await readDeliveryText(ctx.storage, plan) : "";
  const full = finalSlackText(receipt, messages, Number.POSITIVE_INFINITY);
  if (repeatedAnswer(event, continuation, full, opening, planText, plan)) {
    await setInboundStatus(ctx, event, "completed");
    return true;
  }
  if (sameMessage && full && !worked && !withoutPlan(full, planText) && plan?.status === "uncertain") {
    // The plan may or may not be in Slack, and it is the whole answer. Wait until someone confirms or
    // abandons it. An answer with more text posts that text without the plan.
    await setInboundStatus(ctx, event, "uncertain", "delivery_uncertain", planId);
    return true;
  }
  // An abandoned plan that was the whole answer may never have reached Slack. Show the problem
  // instead of sending it again.
  if (sameMessage && full && !worked && !withoutPlan(full, planText) && plan?.status === "abandoned") {
    await setInboundStatus(ctx, event, "failed", "delivery_abandoned");
    return true;
  }
  // A plan Slack may show is never sent again. When the agent kept working but
  // wrote nothing past its opening, even an opening Slack showed shortened is not an answer.
  const covered = planOnly && worked ? full : planText;
  const posted = continuation ? covered : undefined;
  const answer = await readFinal(ctx, event, receipt, {
    limit,
    settle: async (status, diagnostic = "missing_reply") => {
      if (status === "completed") return setInboundStatus(ctx, event, status);
      // Decide before the note is sent, so a later transcript can never add an answer below it.
      if (await saveAnswerDecision(ctx.storage, record, "", diagnostic)) await stop(diagnostic);
    },
    posted,
    planShown: true,
    planIsAnswer: !worked,
    messages,
  });
  return decide(completeAnswer(answer, separate ? planText : undefined, opening));
};
function completeAnswer(answer: string | undefined, posted: string | undefined, opening: string) {
  // The final step no longer includes earlier steps. Preserve the tail of a shortened plan.
  if (!answer || !posted || posted === opening || posted !== limitOpening(opening)) return answer;
  const tail = withoutPlan(opening, posted);
  // A single-message delivery must always leave space for the actual answer.
  return tail.length + answer.length <= maxSlackMessageLength ? tail + answer : answer;
}

async function settleDraft(ctx: CommandContext, event: Inbound, planId: string) {
  if (!event.customReplyDigest) return "transcript" as const;
  const { message } = await draftReply(ctx, event);
  // A file-only draft still needs the answer from the transcript. A captioned
  // upload must be shared even if its caption matches the opening.
  if (event.replyFiles) return message ? undefined : ("transcript" as const);
  const plan = await deliveryJournal(ctx.storage).read(planId);
  if (plan?.status !== "delivered" || message !== (await readDeliveryText(ctx.storage, plan))) return;
  await setInboundStatus(ctx, event, "completed");
  return true as const;
}

const isTool = (part: { type: string }) => part.type === "tool";

// How the request's final text relates to its opening: whether the answer continues the opening's
// own message, whether the agent reasoned or acted after the opening, and whether the final text is
// only the opening.
const openingShape = async (
  ctx: CommandContext,
  planId: string,
  receipt: SessionSubmissionReceipt,
  messages: ConversationMessages,
) => {
  const saved = schemaValue<{ schema: 1; messageId: string; length?: number }>(
    await ctx.storage.records.read(planMessage(ctx, planId)),
  );
  const opener =
    messages.find((message) => message.id === saved?.messageId) ??
    openingMessage(receipt.requestId, messages, receipt.assistantMessageIds);
  const final = finalMessage(receipt, messages);
  const sameMessage = !!opener && final?.id === opener.id && !final.parts.some(isTool);
  // Text the opening gained after it was posted is part of the answer, not the plan.
  const opening = opener ? openingText(opener).slice(0, saved?.length) : "";
  const separate = sameMessage && separateStep(final.parts);
  // Trailing reasoning alone cannot turn a completed answer into a plan unless we posted it early.
  return {
    sameMessage,
    separate,
    continuation: sameMessage && !separate,
    opening,
    worked: !!opener && workedAfterOpening(opener, sameMessage && !saved ? [opener] : messages),
    planOnly: sameMessage && !separate && finalSlackText(receipt, messages, Number.POSITIVE_INFINITY) === opening,
  };
};

function openingIsSeparate(
  opener: ConversationMessages[number],
  receipt: SessionSubmissionReceipt,
  messages: ConversationMessages,
) {
  return (
    opener.parts.some((part) => part.type === "step-finish") ||
    workedAfterOpening(opener, messages) ||
    opener.id !== finalMessage(receipt, messages)?.id
  );
}

async function beforeAnswer(
  { ctx, event, receipt, running, transport, authorize }: FinalReply,
  planId: string,
  messages: ConversationMessages,
) {
  let plan = await deliveryJournal(ctx.storage).read(planId);
  if (!plan) {
    const opening = await completedOpening(ctx, event, receipt, messages);
    if (opening) {
      plan = await replyDelivery(ctx, event, planId, limitOpening(opening));
    } else if (await waitingForPosts(ctx, event)) {
      const skipped = await ctx.storage.records.read(planSkipped(ctx, planId));
      if (!schemaValue(skipped)) await save(ctx.storage, skipped, { schema: 1 });
    }
  }
  if (!plan || replyState(plan) !== "waiting") return;
  if (!event.customReplyDigest) {
    const shape = await openingShape(ctx, planId, receipt, messages);
    if (shape.planOnly && shape.worked) return;
  }
  const result = await dispatchReply({ ...ctx, clearReaction: undefined }, event, plan, running, transport, authorize);
  return !result || replyState(result) === "waiting";
}

function repeatedAnswer(
  event: Inbound,
  continuation: boolean,
  full: string,
  opening: string,
  planText: string,
  plan?: Delivery,
) {
  return (
    !event.replyFiles &&
    !continuation &&
    full &&
    full === opening &&
    limitOpening(opening) === planText &&
    plan?.status === "delivered"
  );
}

async function prepareAnswer(reply: FinalReply, planId: string) {
  const { ctx, event, receipt, running } = reply;
  const conversation = await ctx.sessions.getConversation(receipt.sessionId).catch(async (error) => {
    if (!event.customReplyDigest || (event.replyFiles && !(await draftReply(ctx, event)).message)) throw error;
    return { messages: [] };
  });
  const { messages } = conversation;
  if (await beforeAnswer(reply, planId, messages)) return;
  const shown = await settleEarlyPlan(ctx, event, receipt.requestId, running);
  if (shown === "pending" || (await waitingForPosts(ctx, event))) return;
  return { messages, shown };
}

async function completedOpening(
  ctx: CommandContext,
  event: Inbound,
  receipt: SessionSubmissionReceipt,
  messages: ConversationMessages,
) {
  const opener = openingMessage(receipt.requestId, messages, receipt.assistantMessageIds);
  const opening = opener && openingText(opener);
  const custom = event.customReplyDigest ? (await draftReply(ctx, event)).message : undefined;
  const final = custom ?? finalSlackText(receipt, messages, Number.POSITIVE_INFINITY);
  if (
    opener &&
    receipt.assistantMessageIds.includes(opener.id) &&
    opening &&
    opening !== "NO_SLACK_REPLY" &&
    (final || completedWithTool(receipt, messages)) &&
    final !== "NO_SLACK_REPLY" &&
    opening !== final &&
    (custom || openingIsSeparate(opener, receipt, messages))
  ) {
    return opening;
  }
}
