import { setTimeout as sleep } from "node:timers/promises";
import { type CommandContext, defineCommand, l10n, params } from "@pstdio/sdk/extensions";
import { fenceAgentBinding, resolveAgentApproval } from "./agent-target";
import { channelError, ownerPrincipal, requireTaskAuthority } from "./authorization";
import { readBinding } from "./inbound-store";
import { readConnection } from "./store";

const commandRef = "pstdio.channels.command.prepare-binding-approval";
const waitMs = 10_000;
const unavailable = () => channelError("target_unavailable", "The approved Supervisor binding could not be verified.");

export const prepareBindingApproval = defineCommand({
  id: "prepare-binding-approval",
  title: l10n("bindings.prepareApproval", "Verify Supervisor binding approval"),
  automation: true,
  params: {
    channelId: params.text({ required: true }),
    agentId: params.text(),
    generation: params.number(),
    connectionRevision: params.text({ required: true }),
    expiresAt: params.number({ required: true }),
  },
  async run(ctx, { channelId, agentId, generation, connectionRevision, expiresAt }) {
    const identity = requireTaskAuthority(ctx);
    if (
      identity.subject.kind !== "automation" ||
      identity.subject.commandRef !== commandRef ||
      expiresAt < Date.now() ||
      (await ctx.automation.get(identity.subject.runId))?.status !== "running" ||
      (await ctx.account.projectSyncStatus()).state !== "local"
    )
      throw unavailable();
    const { record, value: connection } = await readConnection(ctx.storage);
    const { value: previous } = await readBinding(ctx.storage, channelId);
    if (
      !connection ||
      connection.deviceId !== identity.deviceId ||
      record.revision !== connectionRevision ||
      previous?.generation !== generation
    )
      throw unavailable();

    // A disconnected app must not prevent the owner from revoking the old binding.
    let target = null;
    if (agentId) {
      if (!connection.inboundAppId) throw unavailable();
      target = await resolveAgentApproval(ctx, {
        agentId,
        channelId,
        teamId: connection.teamId,
        appId: connection.inboundAppId,
      });
    }
    ctx.signal.throwIfAborted();
    if (expiresAt < Date.now()) throw unavailable();
    await fenceAgentBinding(ctx, previous);
    return target;
  },
});

export const verifyBindingApproval = async (
  ctx: CommandContext,
  request: { channelId: string; agentId?: string; generation?: number; connectionRevision: string },
) => {
  ownerPrincipal(requireTaskAuthority(ctx));
  // Human authority is deliberately stripped from nested commands. Only an
  // owner can enqueue this handoff, and the handler verifies its extension-owned run.
  const expiresAt = Date.now() + waitMs;
  const { id } = await ctx.automation.enqueue({
    command: commandRef,
    input: { params: { ...request, expiresAt } },
    key: ctx.storage.ids.create(),
  });
  try {
    while (Date.now() < expiresAt) {
      ctx.signal.throwIfAborted();
      const current = await ctx.automation.get(id);
      if (current?.status === "succeeded") return bindingTarget(current.result, request.agentId);
      if (!current || (current.status !== "queued" && current.status !== "running")) throw unavailable();
      await sleep(100, undefined, { signal: ctx.signal });
    }
    throw unavailable();
  } finally {
    const current = await ctx.automation.get(id);
    if (current?.status === "queued" || current?.status === "running") await ctx.automation.cancel(id);
  }
};

const bindingTarget = (result: unknown, agentId?: string) => {
  if (!agentId && result === null) return undefined;
  if (
    agentId &&
    result &&
    typeof result === "object" &&
    "agentId" in result &&
    result.agentId === agentId &&
    "revision" in result &&
    typeof result.revision === "string" &&
    result.revision
  ) {
    return { agentId, revision: result.revision };
  }
  throw unavailable();
};
