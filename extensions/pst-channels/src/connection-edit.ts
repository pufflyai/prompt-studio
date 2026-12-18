import { defineCommand, type ExtensionContextBase, l10n, params } from "@pstdio/sdk/extensions";
import { changeSlackWorkspace, newSlackConnection, onAssignedDevice, startConnection, stop } from "./connection";
import { discoverSlack, type SlackDetails } from "./slack-setup";
import { type Connection, channelsChanged, readConnection, writeConnection } from "./store";

export const stale = "Slack settings changed. Reopen Slack and try again.";

const workspaceDetails = (connection: Connection, details: SlackDetails): Connection => {
  const { inboundAppId: _app, teamName: _name, editing: _editing, ...base } = connection;
  return {
    ...base,
    ...(details.appId ? { inboundAppId: details.appId } : {}),
    ...(details.teamName ? { teamName: details.teamName } : {}),
  };
};

const finishEditing = async (ctx: ExtensionContextBase) => {
  const { record, value } = await readConnection(ctx.storage);
  if (!value?.editing) return;
  const { editing: _editing, ...next } = value;
  if (!(await writeConnection(ctx.storage, record, next))) throw new Error(stale);
  await ctx.events.emit(channelsChanged, { section: "connections" });
};

// Verify the saved tokens, then start Slack with the workspace they belong to.
export const connect = async (ctx: ExtensionContextBase, expectedRevision: string) => {
  const { record, value } = await readConnection(ctx.storage);
  if (record.revision !== expectedRevision) throw new Error(stale);
  if (value?.desired) return;
  if (value?.runId) throw new Error("Wait for Slack to disconnect before reconnecting.");
  const details = await discoverSlack(ctx, "");
  const base = value ? changeSlackWorkspace(value, details.teamId) : await newSlackConnection(ctx, details.teamId);
  const next = workspaceDetails(base, details);
  if (!(await writeConnection(ctx.storage, record, next))) throw new Error(stale);
  await ctx.events.emit(channelsChanged, { section: "connections" });
  const current = await readConnection(ctx.storage);
  if (
    current.value?.teamId !== next.teamId ||
    current.value.inboundAppId !== next.inboundAppId ||
    current.value.generation !== next.generation ||
    current.value.desired
  )
    throw new Error(stale);
  await startConnection(ctx, current.record.revision);
};

export const disconnect = async (ctx: ExtensionContextBase, expectedRevision: string) => {
  const { record, value } = await readConnection(ctx.storage);
  if (record.revision !== expectedRevision) throw new Error(stale);
  if (value?.desired || value?.runId) await stop(ctx, record.revision);
  await finishEditing(ctx);
};

const revision = params.text({
  label: l10n("connections.revision", "Expected connection revision"),
  required: true,
});

export const editConnection = defineCommand({
  id: "edit-connection",
  title: l10n("settings.editConnection", "Edit connection"),
  params: {
    revision,
    confirmed: params.boolean({ label: l10n("settings.editConfirmed", "Confirmed") }),
  },
  confirmation: {
    kind: "delete",
    confirmedParam: "confirmed",
    description: l10n(
      "settings.editWarning",
      "Slack disconnects while you edit. Messages sent to the app are not received until you save and Slack reconnects.",
    ),
    buttonLabel: l10n("settings.editConfirm", "Disconnect and edit"),
  },
  async run(ctx, input) {
    const { record, value } = await readConnection(ctx.storage);
    if (!value) throw new Error("Add a Slack connection first.");
    await onAssignedDevice(ctx, value);
    if (record.revision !== input.revision) throw new Error(stale);
    const editing = { ...value, editing: true as const };
    if (!(await writeConnection(ctx.storage, record, editing))) throw new Error(stale);
    await ctx.events.emit(channelsChanged, { section: "connections" });
    if (value.desired || value.runId) await stop(ctx);
  },
});

export const cancelConnectionEdit = defineCommand({
  id: "cancel-connection-edit",
  title: l10n("settings.cancelEdit", "Cancel editing"),
  params: { revision },
  async run(ctx, input) {
    const { record, value } = await readConnection(ctx.storage);
    if (!value?.editing) return;
    await onAssignedDevice(ctx, value);
    if (record.revision !== input.revision) throw new Error(stale);
    await connect(ctx, record.revision);
  },
});
