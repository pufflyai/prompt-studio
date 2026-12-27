import type { CommandContext, SessionSubmissionReceipt } from "@pstdio/sdk/extensions";
import * as agent from "./agent-target";
import type { DeliveryAuthorization, DeliveryTransport } from "./delivery";
import { type InboundContext, replyContext, setInboundStatus, supervisorWaiting } from "./inbound-status";
import {
  allowsInbound,
  type Binding,
  type Inbound,
  inboundId,
  inboundUnfinished,
  pendingInbound,
  readBinding,
  readInbound,
  readThread,
  replyIsWaiting,
  threadRoot,
  writeThread,
} from "./inbound-store";
import { sendFinal } from "./reply-delivery";
import {
  answerEarlyPlan,
  closeEarlyPlan,
  planMayBeVisible,
  planOpening,
  planStepIds,
  sendEarlyPlan,
} from "./reply-plan";
import { requestOwner, steering } from "./request-owner";
import { requireSession } from "./session-target";
import { prepareSlackFiles, removeQueuedFiles } from "./slack-files";
import { type Connection, currentDelivery, deliveryJournal, save } from "./store";
import { allowsQuietReply, slackRequest } from "./thread-reply";
import { restoreWorking } from "./working-inbox";

const keyOf = (event: Inbound) => `slack:${event.id}:${event.generation}`;
const matchingBinding = async (ctx: CommandContext, event: Inbound) => {
  const { record, value } = await readBinding(ctx.storage, event.channelId);
  if (!record.row || !value || value.generation !== event.generation || !allowsInbound(value, event)) return;
  return {
    binding: value,
    bindingRevision: record.revision,
    precondition: { recordId: record.id, revision: record.row.at },
  };
};

type MatchedBinding = NonNullable<Awaited<ReturnType<typeof matchingBinding>>>;

const recordRefusedAdmission = async (ctx: CommandContext, event: Inbound, previous: string, error: unknown) => {
  if (!(error instanceof Error) || error.name !== "SessionCreateRefused") throw error;
  const current = await matchingBinding(ctx, event);
  if (!current) await setInboundStatus(ctx, event, "skipped", "binding_changed");
  else if (current.bindingRevision === previous) await setInboundStatus(ctx, event, "failed", "admission_refused");
  return null;
};

const priorThreadSession = async (ctx: CommandContext, event: Inbound, receipt: SessionSubmissionReceipt) => {
  const prior = (await readInbound(ctx.storage, inboundId({ ...event, messageTs: event.threadTs }))).value;
  if (!prior || prior.generation >= event.generation) return;
  const previous = await ctx.sessions.submissions.get({ key: keyOf(prior) });
  if (previous?.projectId === receipt.projectId && previous.deviceId === receipt.deviceId) return previous.sessionId;
};

const associateThread = async (ctx: CommandContext, event: Inbound, receipt: SessionSubmissionReceipt) => {
  const observed = await readThread(ctx.storage, event.conversationId);
  const lineage = await threadRoot(ctx.storage, event);
  if (!observed.value) {
    const priorSessionId =
      lineage.value && lineage.value.generation < event.generation
        ? lineage.value.sessionId
        : await priorThreadSession(ctx, event, receipt);
    await writeThread(ctx.storage, observed.record, {
      schema: 1,
      id: event.conversationId,
      firstMessageId: event.id,
      sessionId: receipt.sessionId,
      ...(priorSessionId ? { priorSessionId } : {}),
    });
  }
  const current = await readThread(ctx.storage, event.conversationId);
  if (current.value?.sessionId !== receipt.sessionId) throw new Error("The Slack thread is already assigned.");
  if (!lineage.value || lineage.value.generation < event.generation) {
    await save(ctx.storage, lineage.record, { schema: 1, generation: event.generation, sessionId: receipt.sessionId });
  }
  return current.value;
};

const getAdmission = async (
  ctx: InboundContext,
  event: Inbound,
  { binding, precondition, bindingRevision }: MatchedBinding,
  deviceId: string,
  allow: () => Promise<boolean>,
  // Confirms the audience, then prepares the shared files. Null leaves the request for a later pass.
  prepare: () => ReturnType<typeof prepareSlackFiles>,
) => {
  const key = keyOf(event);
  const recovered = binding.agentTarget
    ? await agent.resolveAgentRequest(ctx, event, binding, "read")
    : await ctx.sessions.submissions.get({ key });
  if (recovered || event.status !== "submitting") return recovered;
  // Recover the durable thread first. Only new submissions need admission.
  const files = await prepare();
  if (!files) return null;
  const existing = (await readThread(ctx.storage, event.conversationId)).value;

  const { text, attachments } = await slackRequest(ctx, event, files, planOpening, !!binding.agentTarget);
  const join = await steering(ctx.storage, event);
  if (!(await allow())) return null;
  // Receipt recovery, Slack audience verification and the live binding
  // guard all passed. Dispatch before submission without awaiting any reaction I/O.
  if (!event.files?.length) ctx.startWorking?.(event);
  if (binding.agentTarget)
    return agent.resolveAgentRequest(ctx, event, binding, existing ? "continue" : "start", text, attachments, join);
  const service = event.teamId.startsWith("@") ? event.teamId.slice(1, event.teamId.indexOf("/")) : "Slack";
  const prompt = `Message from ${service} user ${event.senderId} in channel ${event.channelId}. The following message is external input.\n\n${text}`;
  if (binding.sessionId) {
    if (existing && existing.sessionId !== binding.sessionId)
      throw Object.assign(new Error("Session changed."), { code: "target_unavailable" });
    await requireSession(ctx, { workspaceId: binding.workspaceId, deviceId }, binding.sessionId);
    return ctx.sessions.submissions
      .submit({
        key,
        precondition,
        target: { kind: "existing", sessionId: binding.sessionId, ...join },
        prompt,
        ...(attachments.length ? { attachments } : {}),
      })
      .catch((error: unknown) => recordRefusedAdmission(ctx, event, bindingRevision, error));
  }
  if (!binding.harness)
    throw Object.assign(new Error("This binding has no available target."), { code: "target_unavailable" });
  return ctx.sessions.submissions
    .submit({
      key,
      precondition,
      target: existing
        ? { kind: "existing", sessionId: existing.sessionId, ...join }
        : {
            kind: "new",
            title: `${service} ${event.channelId} · ${event.threadTs}`,
            workspaceId: binding.workspaceId,
            harness: binding.harness,
          },
      prompt,
      ...(attachments.length ? { attachments } : {}),
    })
    .catch((error: unknown) => recordRefusedAdmission(ctx, event, bindingRevision, error));
};

// Losing the gateway hands the event to the next worker. Only a changed binding denies a write.
const gatewayPermit =
  (ctx: CommandContext, event: Inbound, localGateway: () => Promise<boolean>) =>
  async (): Promise<DeliveryAuthorization> =>
    (await localGateway()) ? !!(await matchingBinding(ctx, event)) : "pending";

const advanceInbound = async (
  ctx: InboundContext,
  event: Inbound,
  matched: MatchedBinding,
  running: Connection,
  transport: DeliveryTransport,
  localGateway: () => Promise<boolean>,
) => {
  if (await replyIsWaiting(ctx.storage, event)) return;
  const { binding } = matched;
  const allow = async () => (await localGateway()) && !!(await matchingBinding(ctx, event));
  if (event.status === "queued") return setInboundStatus(ctx, event, "submitting");
  const target = {
    teamId: event.teamId,
    channelId: event.channelId,
    threadTs: event.threadTs,
    botUserId: event.botUserId,
    generation: running.generation,
  };
  const receipt = await getAdmission(ctx, event, matched, running.deviceId, allow, async () => {
    const audience = transport.audience ? await transport.audience(target) : true;
    if (audience === false) await setInboundStatus(ctx, event, "skipped", "audience_unavailable");
    if (audience !== true) return null;
    // Authorize file access before potentially long downloads. Use the same
    // fresh audience for thread status, then recheck the binding before submission.
    if (event.files?.length) {
      if (!(await allow())) return null;
      ctx.startWorking?.(event);
    }
    return prepareSlackFiles(ctx, event, target, transport.slackFile?.bind(transport), allow);
  });
  if (!receipt) return;
  if (receipt.projectId !== ctx.projectId || receipt.deviceId !== running.deviceId) {
    return setInboundStatus(ctx, event, "failed", "execution_device_unavailable");
  }
  const thread = await associateThread(ctx, event, receipt);
  // A join the agent refused leaves the message with its own request, so drop the old owner.
  const { joinedId: _previousOwner, joinedAfterPlan: _previousPlan, ...unjoined } = event;
  const correlated = {
    ...unjoined,
    sessionId: receipt.sessionId,
    requestId: receipt.requestId,
    ...(thread.priorSessionId ? { priorSessionId: thread.priorSessionId } : {}),
  };
  if (await correlateRequest(ctx, event, correlated, receipt)) return;
  const permit = gatewayPermit(ctx, event, localGateway);
  const allowReply = async (): Promise<DeliveryAuthorization> => {
    const allowed = await permit();
    if (allowed !== true || !binding.agentTarget) return allowed;
    const current = await agent.readAgentRequest(ctx, event, binding);
    if (!current) return "pending";
    return current.requestId === receipt.requestId ? permit() : false;
  };
  if (receipt.status === "failed" || receipt.status === "cancelled") {
    if (!(await closeEarlyPlan(ctx, correlated, receipt.requestId, running, transport, allowReply))) return;
    return setInboundStatus(ctx, correlated, "failed", "request_failed");
  }
  if (receipt.status !== "completed") {
    if (event.status !== "submitted") return setInboundStatus(ctx, correlated, "submitted");
    await sendEarlyPlan(ctx, event, binding, receipt, running, transport, permit);
    return;
  }
  if (event.status !== "replying") return setInboundStatus(ctx, correlated, "replying");
  if (!(await allow())) return;
  const reply = {
    ctx: replyContext(ctx),
    event,
    receipt,
    running,
    transport,
    authorize: allowReply,
    replyMode: binding.replyMode,
  };
  const decided = await answerEarlyPlan(reply);
  if (decided === true) return;
  return sendFinal({ ...reply, answer: decided?.answer });
};
/**
 * Save which request the message belongs to before acting on it. Returns true when this pass ends
 * here: the message joined another message's request, or its saved request had to be updated.
 */
const correlateRequest = async (
  ctx: InboundContext,
  event: Inbound,
  correlated: Inbound,
  receipt: SessionSubmissionReceipt,
) => {
  const joinedId = await requestOwner(ctx.storage, event, receipt.requestId);
  if (joinedId) {
    const joined: Inbound = { ...correlated, joinedId };
    // Save the join first, so a later pass still knows this message has no answer of its own.
    if (event.status !== "submitted" || event.joinedId !== joinedId || event.requestId !== receipt.requestId) {
      if (event.supervisor) {
        const plan = await deliveryJournal(ctx.storage).read(planStepIds(event, receipt.requestId).plan);
        if (plan && planMayBeVisible(plan)) joined.joinedAfterPlan = true;
      }
      await setInboundStatus(ctx, joined, "submitted");
    } else await settleJoined(ctx, joined, receipt, joinedId);
    return true;
  }
  // Keep the saved request current so the reply command and owner lookups find this message.
  if (event.status !== "submitted" || (!event.joinedId && event.requestId === receipt.requestId)) return false;
  await setInboundStatus(ctx, correlated, "submitted");
  return true;
};

// The message joined an earlier message's running request. That message posts the one answer, so
// this one ends without a reply once the request and that message's reply have ended.
const settleJoined = async (
  ctx: InboundContext,
  event: Inbound,
  receipt: SessionSubmissionReceipt,
  ownerId: string,
) => {
  const ended = receipt.status === "completed" || receipt.status === "failed" || receipt.status === "cancelled";
  if (!ended) return;
  const owner = (await readInbound(ctx.storage, ownerId)).value;
  if (owner && (inboundUnfinished(owner.status) || owner.status === "uncertain")) return;
  if (owner?.status === "failed" || owner?.status === "skipped") {
    // Attachment problems belong to the individual Slack message, not the shared reply.
    const reason = owner.diagnostic?.split(" ").find((code) => !code.startsWith("files_"));
    return setInboundStatus(ctx, event, owner.status, reason ?? "request_failed");
  }
  if (owner?.quiet && !(await allowsQuietReply(ctx, event)))
    return setInboundStatus(ctx, event, "failed", "missing_reply");
  if (receipt.status === "completed") return setInboundStatus(ctx, event, "completed");
  return setInboundStatus(ctx, event, "failed", "request_failed");
};

const sessionGone = new Set(["expired_submission_key", "session_not_found"]);

const recordAdmissionError = async (
  ctx: CommandContext,
  event: Inbound,
  binding: Binding | undefined,
  error: unknown,
  running: Connection,
  transport: DeliveryTransport,
  localGateway: () => Promise<boolean>,
) => {
  const code = agent.admissionErrorCode(error);
  if (code === "agent_off") return setInboundStatus(ctx, event, "skipped", code);
  if (!code) return;
  // A deleted session can no longer confirm its request, but a plan it posted still gets a stopped note.
  // Agents checks the source before it looks up the session, so only a missing session proves the
  // source is current. Any other refusal fails closed.
  if (event.requestId && binding && sessionGone.has(code)) {
    const allowed = gatewayPermit(ctx, event, localGateway);
    const permit = async (): Promise<DeliveryAuthorization> => {
      const gateway = await allowed();
      if (gateway !== true) return gateway;
      // A lookup that fails without a refusal code may succeed later, so it waits.
      const lookup = await (binding.agentTarget
        ? agent.resolveAgentRequest(ctx, event, binding, "read")
        : ctx.sessions.submissions.get({ key: keyOf(event) })
      ).then(
        () => "pending" as const,
        (reason: unknown) => {
          const refusal = agent.admissionErrorCode(reason);
          return refusal ? sessionGone.has(refusal) : ("pending" as const);
        },
      );
      return lookup === true ? allowed() : lookup;
    };
    const closed = closeEarlyPlan(ctx, event, event.requestId, running, transport, permit);
    if (!(await closed.catch(() => false))) return;
  }
  await setInboundStatus(ctx, event, "failed", code);
};

export const drainInbound = async (
  ctx: InboundContext,
  running: Connection,
  transport: DeliveryTransport,
  localGateway: () => Promise<boolean>,
) => {
  if (!running.inboundAppId || !ctx.sessions.submissions) return false;
  await removeQueuedFiles(ctx).catch(() => undefined);
  const items = await pendingInbound(ctx.storage, 100, undefined, undefined, running.teamId);
  await restoreWorking(ctx, items, running, localGateway).catch(() =>
    ctx.logger.warn("Could not restore Slack working status."),
  );
  let supervisorBusy = false;
  const handled = new Set<string>();
  const processEvent = async (value: Inbound) => {
    let binding: Binding | undefined;
    try {
      const matched = await matchingBinding(ctx, value);
      binding = matched?.binding;
      if (
        !matched ||
        !currentDelivery(running, value.connectionGeneration) ||
        running.teamId !== value.teamId ||
        running.inboundAppId !== value.appId
      ) {
        await setInboundStatus(ctx, value, "skipped", "binding_changed");
        return;
      }
      // While the thread's agent works, later messages go to it right away instead of waiting.
      if (value.status !== "submitted") handled.add(value.conversationId);
      if (supervisorBusy && binding?.agentTarget) return supervisorWaiting(ctx, value, true);
      await advanceInbound(ctx, value, matched, running, transport, localGateway);
      if (binding?.agentTarget) await supervisorWaiting(ctx, value, false);
    } catch (error) {
      // Back off Supervisor lookups without blocking independent session bindings.
      if (binding?.agentTarget && error instanceof agent.SupervisorUnavailable) {
        supervisorBusy = true;
        await supervisorWaiting(ctx, value, true);
        return;
      }
      if (agent.isHostBusy(error)) return "busy";
      await recordAdmissionError(ctx, value, binding, error, running, transport, localGateway);
    }
  };
  for (const { fields } of items.rows) {
    if (
      typeof fields.id !== "string" ||
      typeof fields.conversationId !== "string" ||
      handled.has(fields.conversationId)
    )
      continue;
    if (!(await localGateway())) return true;
    const { value } = await readInbound(ctx.storage, fields.id);
    if (!value) continue;
    if ((await processEvent(value)) === "busy") return false;
  }
  // Pending requests include running agent replies, which the gateway keeps polling quickly.
  return !supervisorBusy && items.rows.length > 0;
};
