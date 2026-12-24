import {
  type CommandContext,
  type CommandOutcome,
  commandRef,
  type SessionSubmissionReceipt,
} from "@pstdio/sdk/extensions";
import { channelError } from "./authorization";
import type { Binding, Inbound } from "./inbound-store";
import { accountOf, conversationOf, providerOf } from "./providers";

type TargetSelection = { agentId: string; revision: string };
type Installation = { agentId: string; appId: string; teamId: string; channelId: string };
const version = (teamId: string) => (teamId.startsWith("@") ? 2 : 1);
const address = (teamId: string, channelId: string, thread?: string) =>
  version(teamId) === 2
    ? {
        address: {
          version: 2,
          provider: providerOf(teamId),
          account: accountOf(teamId),
          conversation: conversationOf(channelId),
          thread,
        },
      }
    : {};
type TargetLookup = Installation & {
  revision: string;
  threadId: string;
  bindingGeneration: number;
  eventId: string;
  alertOccurrenceId?: string;
  prompt?: string;
  attachments?: { file_id: string }[];
};
type PolicyResult = TargetSelection & { contractVersion: 1 | 2; conditionalSteering?: boolean; enabled?: boolean };
type TargetResult = {
  contractVersion: 1 | 2;
  runId: string;
  status: "queued" | "submitted" | "skipped";
  target: (SessionSubmissionReceipt & { audiencePartition: string }) | null;
};

const policy = commandRef<Installation, PolicyResult>({ extensionId: "pstdio.agents", id: "external-policy" });
const retire = commandRef<
  Installation & { revision: string; generation: number },
  { contractVersion: 1 | 2; fenced: true }
>({ extensionId: "pstdio.agents", id: "external-fence-binding" });
const commands = {
  start: commandRef<TargetLookup, TargetResult>({ extensionId: "pstdio.agents", id: "external-start" }),
  continue: commandRef<TargetLookup, TargetResult>({ extensionId: "pstdio.agents", id: "external-continue" }),
  read: commandRef<TargetLookup, TargetResult>({ extensionId: "pstdio.agents", id: "external-receipt" }),
};

export class SupervisorUnavailable extends Error {
  readonly code = "extension_runtime_load_failed";
}

async function checkReload(ctx: Pick<CommandContext, "commands" | "extensions">, code?: string) {
  if (code !== "command_not_found") return;
  const inventory = await ctx.extensions?.list();
  // Inventory and command registration change independently. Absence during
  // promotion cannot prove removal. Never admit work without a valid receipt.
  const entries = inventory?.extensions.filter((e) => e.extensionId === "pstdio.agents");
  if (
    entries &&
    (!entries.length || entries.some((e) => e.enabled && (e.status === "pending" || e.status === "loaded")))
  )
    throw new SupervisorUnavailable("Supervisor is loading.");
}

const notAvailable = () =>
  channelError("target_unavailable", "Check that Supervisor is installed and available on this device.");

export const lookupSupervisor = async (ctx: Pick<CommandContext, "commands" | "extensions">, input: Installation) => {
  const resolved = await ctx.commands.execute(policy, {
    params: { ...input, ...address(input.teamId, input.channelId) },
  });
  if (!resolved.ok) {
    throwIfHostBusy(resolved);
    await checkReload(ctx, resolved.code);
    throw notAvailable();
  }
  if (
    resolved.value?.contractVersion !== version(input.teamId) ||
    resolved.value.agentId !== input.agentId ||
    !resolved.value.revision
  ) {
    throw notAvailable();
  }
  return resolved.value;
};

export const resolveAgentTarget = async (ctx: CommandContext, input: Installation) => {
  const { agentId, revision } = await lookupSupervisor(ctx, input);
  return { agentId, revision };
};

export const fenceAgentBinding = async (
  ctx: CommandContext,
  binding: NonNullable<Binding["pendingRetirement"]>["previous"],
) => {
  if (!binding?.enabled || !binding.agentTarget) return;
  const result = await ctx.commands.execute(retire, {
    params: {
      ...binding.agentTarget,
      ...address(binding.teamId, binding.channelId),
      appId: binding.appId,
      teamId: binding.teamId,
      channelId: binding.channelId,
      generation: binding.generation + 1,
    },
  });
  if (!result.ok && result.code === "command_not_found") return;
  if (!result.ok || result.value?.contractVersion !== version(binding.teamId) || result.value.fenced !== true)
    throw notAvailable();
};

const audiencePartition = (event: Inbound, selection: TargetSelection) =>
  Bun.CryptoHasher.hash(
    "sha256",
    JSON.stringify([
      selection.agentId,
      selection.revision,
      event.appId,
      event.teamId,
      event.channelId,
      event.threadTs,
      event.generation,
    ]),
    "hex",
  );

const receiptStatuses = new Set([
  "accepted",
  "queued",
  "running",
  "awaiting-input",
  "completed",
  "failed",
  "cancelled",
]);
const isReceipt = (receipt: TargetResult["target"]): receipt is NonNullable<TargetResult["target"]> =>
  Boolean(receipt) &&
  typeof receipt?.key === "string" &&
  typeof receipt.deviceId === "string" &&
  typeof receipt.sessionId === "string" &&
  typeof receipt.requestId === "string" &&
  receiptStatuses.has(receipt.status) &&
  Array.isArray(receipt.assistantMessageIds) &&
  receipt.assistantMessageIds.every((id) => typeof id === "string");

const terminalSessionErrors = new Set(["idempotency_conflict", "expired_submission_key", "session_not_found"]);
function sessionErrorCode(reason?: string) {
  if (reason?.startsWith("Session not found: ")) return "session_not_found";
  return reason && terminalSessionErrors.has(reason) ? reason : undefined;
}

export function admissionErrorCode(error: unknown) {
  const code = error && typeof error === "object" && "code" in error ? error.code : undefined;
  if (code === "agent_off" || code === "target_unavailable" || code === "admission_refused") return code;
  return (
    sessionErrorCode(typeof code === "string" ? code : undefined) ??
    sessionErrorCode(error instanceof Error ? error.message : undefined)
  );
}

// The host is saturated or reloading extensions. The target may already have admitted the
// request, so callers keep it pending and back off instead of retrying right away.
const hostBusyCodes = new Set([
  "extension_overloaded",
  "extension_runtime_generation_stale",
  "extension_runtime_load_failed",
]);
export const isHostBusy = (error: unknown) =>
  !!error && typeof error === "object" && "code" in error && hostBusyCodes.has(error.code as string);

function throwIfHostBusy(outcome: Extract<CommandOutcome, { ok: false }>) {
  const serialized = outcome.error;
  const code = serialized && "code" in serialized ? serialized.code : outcome.code;
  if (typeof code === "string" && hostBusyCodes.has(code))
    throw channelError(code, serialized?.message ?? outcome.reason);
  return code;
}

const unresolvedAdmission = (outcome: Extract<CommandOutcome, { ok: false }>) => {
  const serialized = outcome.error;
  const code = throwIfHostBusy(outcome);
  const reason = serialized?.message ?? outcome.reason;
  if (typeof code === "string" && terminalSessionErrors.has(code)) throw channelError(code, reason);
  const terminal = sessionErrorCode(reason);
  if (terminal) throw channelError(terminal, reason);
  if (serialized?.name === "SessionCreateRefused")
    throw channelError("admission_refused", "The host refused this Slack request.");
  if (code === "target_unavailable" || code === "command_not_found" || outcome.status === "rejected")
    throw notAvailable();
  // The target may have admitted the task before the command result was lost.
  // Leave the event pending so its next drain can recover the durable receipt.
  return null;
};

// Reply permission waits while the host is busy, like any other unconfirmed lookup.
export const readAgentRequest = (ctx: CommandContext, event: Inbound, binding: Binding) =>
  resolveAgentRequest(ctx, event, binding, "read").catch((error: unknown) => {
    if (isHostBusy(error)) return null;
    throw error;
  });

async function steeringGuard(
  ctx: CommandContext,
  event: Inbound,
  selection: TargetSelection,
  operation: keyof typeof commands,
  join: { steerIfRequestId?: string },
) {
  if (operation !== "read" && (event.alertOccurrenceId || join.steerIfRequestId) && version(event.teamId) === 1) {
    const support = await lookupSupervisor(ctx, {
      agentId: selection.agentId,
      teamId: event.teamId,
      channelId: event.channelId,
      appId: event.appId,
    });
    if (!support.conditionalSteering && event.alertOccurrenceId) throw notAvailable();
    if (!support.conditionalSteering) return {};
  }
  return join;
}

export const resolveAgentRequest = async (
  ctx: CommandContext,
  event: Inbound,
  binding: Binding,
  operation: keyof typeof commands,
  prompt?: string,
  attachments: { file_id: string }[] = [],
  join: { steerIfRequestId?: string } = {},
) => {
  const selection = binding.agentTarget;
  if (!selection) throw notAvailable();
  const guard = await steeringGuard(ctx, event, selection, operation, join);
  const outcome = await ctx.commands.execute(commands[operation], {
    params: {
      ...selection,
      ...address(event.teamId, event.channelId, event.threadTs),
      ...guard,
      teamId: event.teamId,
      appId: event.appId,
      channelId: event.channelId,
      threadId: event.threadTs,
      bindingGeneration: event.generation,
      eventId: event.id,
      ...(operation === "start" && event.alertOccurrenceId ? { alertOccurrenceId: event.alertOccurrenceId } : {}),
      ...(prompt ? { prompt } : {}),
      // Only send the field when needed so messages without files still reach an older Agents extension.
      ...(prompt && attachments.length ? { attachments } : {}),
    },
  });
  if (!outcome.ok) {
    await checkReload(ctx, outcome.code);
    return unresolvedAdmission(outcome);
  }
  if (outcome.value?.contractVersion !== version(event.teamId)) throw notAvailable();
  if (outcome.value.status === "queued" && !outcome.value.target) return null;
  if (outcome.value.status === "skipped" && !outcome.value.target && operation !== "read")
    throw channelError("agent_off", "This agent is off.");
  const receipt = outcome.value.target;
  if (
    outcome.value.status !== "submitted" ||
    !isReceipt(receipt) ||
    receipt.projectId !== ctx.projectId ||
    receipt.audiencePartition !== audiencePartition(event, selection)
  )
    throw notAvailable();
  return receipt;
};
