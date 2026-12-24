import { defineCommand, type ExtensionContextBase, l10n, params } from "@pstdio/sdk/extensions";
import { fenceAgentBinding } from "./agent-target";
import { channelError, requireTaskAuthority } from "./authorization";
import { readBinding, writeBinding } from "./inbound-store";
import { channelsChanged, readConnection } from "./store";

// Keep the command ID recognized by older Agents installations when retiring a source.
const commandRef = "pstdio.channels.command.prepare-binding-approval";
const unavailable = () => channelError("target_unavailable", "Could not retire the previous Supervisor source.");

export const retireBinding = defineCommand({
  id: "prepare-binding-approval",
  title: l10n("bindings.retire", "Retire previous Supervisor source"),
  automation: true,
  params: {
    channelId: params.text({ required: true }),
    generation: params.number({ required: true }),
  },
  async run(ctx, { channelId, generation }) {
    const identity = requireTaskAuthority(ctx);
    if (
      identity.subject.kind !== "automation" ||
      identity.subject.commandRef !== commandRef ||
      (await ctx.automation.get(identity.subject.runId))?.status !== "running"
    )
      throw unavailable();
    const { value: connection } = await readConnection(ctx.storage, channelId);
    const { record: bindingRecord, value: binding } = await readBinding(ctx.storage, channelId);
    if (connection?.deviceId !== identity.deviceId || binding?.generation !== generation) throw unavailable();

    // The old Slack app can be disconnected before its binding retirement recovers.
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
  },
});

export const queueRetirement = (ctx: ExtensionContextBase, channelId: string, generation: number) =>
  ctx.automation.enqueue({
    command: commandRef,
    input: { params: { channelId, generation } },
    key: ctx.storage.ids.create(),
  });

export const reconcileBindingRetirements = async (ctx: ExtensionContextBase) => {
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
    await queueRetirement(ctx, fields.channelId, fields.generation);
  }
};
