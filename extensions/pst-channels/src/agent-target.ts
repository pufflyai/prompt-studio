import {
  type CommandContext,
  type CommandOutcome,
  commandRef,
  type SessionSubmissionReceipt,
} from "@pstdio/sdk/extensions";
import { channelError } from "./authorization";
import type { Binding, Inbound } from "./inbound-store";

type TargetSelection = { agentId: string; revision: string };
type Installation = { agentId: string; appId: string; teamId: string; channelId: string };
type TargetLookup = Installation & {
  revision: string;
  threadId: string;
  bindingGeneration: number;
  eventId: string;
  alertOccurrenceId?: string;
  prompt?: string;
  attachments?: { file_id: string }[];
};
type PolicyResult = TargetSelection & { contractVersion: 1; enabled?: boolean };
type TargetResult = {
  contractVersion: 1;
  runId: string;
  status: "queued" | "submitted" | "skipped";
  target: (SessionSubmissionReceipt & { audiencePartition: string }) | null;
};

const policy = commandRef<Installation, PolicyResult>({ extensionId: "pstdio.agents", id: "external-policy" });
const retire = commandRef<
  Installation & { revision: string; generation: number },
  { contractVersion: 1; fenced: true }
>({ extensionId: "pstdio.agents", id: "external-fence-binding" });
const commands = {
  start: commandRef<TargetLookup, TargetResult>({ extensionId: "pstdio.agents", id: "external-start" }),
  continue: commandRef<TargetLookup, TargetResult>({ extensionId: "pstdio.agents", id: "external-continue" }),
  read: commandRef<TargetLookup, TargetResult>({ extensionId: "pstdio.agents", id: "external-receipt" }),
};

const notAvailable = () =>
  channelError("target_unavailable", "Check that Supervisor is installed and available on this device.");

export const lookupSupervisor = async (ctx: Pick<CommandContext, "commands">, input: Installation) => {
  const resolved = await ctx.commands.execute(policy, { params: input });
  if (
    !resolved.ok ||
    resolved.value?.contractVersion !== 1 ||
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
      appId: binding.appId,
      teamId: binding.teamId,
      channelId: binding.channelId,
      generation: binding.generation + 1,
    },
  });
  if (!result.ok && result.code === "command_not_found") return;
  if (!result.ok || result.value?.contractVersion !== 1 || result.value.fenced !== true) throw notAvailable();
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

const unresolvedAdmission = (outcome: Extract<CommandOutcome, { ok: false }>) => {
  const serialized = outcome.error;
  const code = serialized && "code" in serialized ? serialized.code : outcome.code;
  const reason = serialized?.message ?? outcome.reason;
  if (typeof code === "string" && hostBusyCodes.has(code)) throw channelError(code, reason);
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

export const resolveAgentRequest = async (
  ctx: CommandContext,
  event: Inbound,
  binding: Binding,
  operation: keyof typeof commands,
  prompt?: string,
  attachments: { file_id: string }[] = [],
) => {
  const selection = binding.agentTarget;
  if (!selection) throw notAvailable();
  const outcome = await ctx.commands.execute(commands[operation], {
    params: {
      ...selection,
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
  if (!outcome.ok) return unresolvedAdmission(outcome);
  if (outcome.value?.contractVersion !== 1) throw notAvailable();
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
