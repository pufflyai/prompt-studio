import { type CommandContext, commandRef, type SessionSubmissionReceipt } from "@pstdio/sdk/extensions";
import { channelError } from "./authorization";
import type { Binding, Inbound } from "./inbound-store";

type TargetSelection = { agentId: string; revision: string };
type Installation = { agentId: string; appId: string; teamId: string; channelId: string };
type TargetLookup = Installation & {
  revision: string;
  threadId: string;
  bindingGeneration: number;
  eventId: string;
  prompt?: string;
};
type PolicyResult = TargetSelection & { contractVersion: 1 };
type TargetResult = {
  contractVersion: 1;
  runId: string;
  status: "queued" | "submitted";
  target: (SessionSubmissionReceipt & { audiencePartition: string }) | null;
};

const policy = commandRef<Installation, PolicyResult>({ extensionId: "pstdio.agents", id: "external-policy" });
const commands = {
  start: commandRef<TargetLookup, TargetResult>({ extensionId: "pstdio.agents", id: "external-start" }),
  continue: commandRef<TargetLookup, TargetResult>({ extensionId: "pstdio.agents", id: "external-continue" }),
  read: commandRef<TargetLookup, TargetResult>({ extensionId: "pstdio.agents", id: "external-receipt" }),
};

const notAvailable = () => channelError("target_unavailable", "The approved Agents target is unavailable or changed.");

export const resolveAgentApproval = async (ctx: CommandContext, input: Installation) => {
  const resolved = await ctx.commands.execute(policy, { params: input });
  if (
    !resolved.ok ||
    resolved.value?.contractVersion !== 1 ||
    resolved.value.agentId !== input.agentId ||
    !resolved.value.revision
  ) {
    throw notAvailable();
  }
  return { agentId: resolved.value.agentId, revision: resolved.value.revision };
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

export const resolveAgentRequest = async (
  ctx: CommandContext,
  event: Inbound,
  binding: Binding,
  operation: keyof typeof commands,
  prompt?: string,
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
      ...(prompt ? { prompt } : {}),
    },
  });
  if (!outcome.ok || outcome.value?.contractVersion !== 1) throw notAvailable();
  if (outcome.value.status === "queued" && !outcome.value.target) return null;
  const receipt = outcome.value.target;
  if (
    outcome.value.status !== "submitted" ||
    !receipt ||
    !receipt.sessionId ||
    !receipt.requestId ||
    receipt.projectId !== ctx.projectId ||
    receipt.audiencePartition !== audiencePartition(event, selection)
  )
    throw notAvailable();
  return receipt;
};
