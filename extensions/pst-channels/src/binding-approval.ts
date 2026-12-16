import { setTimeout as sleep } from "node:timers/promises";
import { type CommandContext, defineCommand, type ExtensionContextBase, l10n, params } from "@pstdio/sdk/extensions";
import { fenceAgentBinding, resolveAgentApproval } from "./agent-target";
import { channelError, ownerPrincipal, requireTaskAuthority } from "./authorization";
import { readBinding, writeBinding } from "./inbound-store";
import { channelsChanged, readConnection } from "./store";

const commandRef = "pstdio.channels.command.prepare-binding-approval";
const waitMs = 10_000;
const unavailable = () =>
  channelError(
    "target_unavailable",
    "Check access for this Slack channel in Supervisor → Instructions → Channels, then choose Supervisor again.",
  );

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
    retirePending: params.boolean(),
  },
  async run(ctx, { channelId, agentId, generation, connectionRevision, expiresAt, retirePending }) {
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
    const { record: bindingRecord, value: binding } = await readBinding(ctx.storage, channelId);
    if (connection?.deviceId !== identity.deviceId || binding?.generation !== generation) throw unavailable();

    // The old Slack app can be disconnected before its binding retirement recovers.
    if (retirePending) {
      if (!binding?.pendingRetirement) return null;
      const { pendingRetirement, ...next } = binding;
      await fenceAgentBinding(ctx, pendingRetirement.previous);
      ctx.signal.throwIfAborted();
      if (
        !(await writeBinding(ctx.storage, { ...next, enabled: pendingRetirement.enableAfterRetirement }, bindingRecord))
      )
        throw unavailable();
      await ctx.events.emit(channelsChanged, { section: "bindings" });
      return null;
    }
    if (!agentId || !connection.inboundAppId || record.revision !== connectionRevision) throw unavailable();
    return resolveAgentApproval(ctx, { agentId, channelId, teamId: connection.teamId, appId: connection.inboundAppId });
  },
});

type ApprovalRequest = {
  channelId: string;
  agentId?: string;
  generation?: number;
  connectionRevision: string;
  retirePending?: boolean;
};

const queueApproval = (ctx: ExtensionContextBase, request: ApprovalRequest, expiresAt: number) =>
  ctx.automation.enqueue({
    command: commandRef,
    input: { params: { ...request, expiresAt } },
    key: ctx.storage.ids.create(),
  });

export const verifyBindingApproval = async (ctx: CommandContext, request: ApprovalRequest) => {
  ownerPrincipal(requireTaskAuthority(ctx));
  // Human authority is deliberately stripped from nested commands. Only an
  // owner can enqueue this handoff, and the handler verifies its extension-owned run.
  const expiresAt = Date.now() + waitMs;
  const { id } = await queueApproval(ctx, request, expiresAt);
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

export const reconcileBindingRetirements = async (ctx: ExtensionContextBase, connectionRevision: string) => {
  const active = await ctx.automation.list({ commandId: commandRef, status: ["queued", "running"], limit: 1 });
  if (active.length) return;
  const pending = await ctx.storage.records.query({
    index: "slack-bindings",
    where: { field: "retiringGeneration", op: "exists" },
    fields: ["channelId", "generation"],
    limit: 20,
  });
  for (const { fields } of pending.records) {
    if (typeof fields.channelId !== "string" || typeof fields.generation !== "number") continue;
    await queueApproval(
      ctx,
      { channelId: fields.channelId, generation: fields.generation, connectionRevision, retirePending: true },
      Date.now() + waitMs,
    );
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
