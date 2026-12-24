import { type CommandContext, commandRef, defineCommand, l10n, params } from "@pstdio/sdk/extensions";
import { configureSource, connectBeforeAdding, currentSource, inboundCommands, ownerConnection } from "./bindings";
import { newSlackConnection } from "./connection";
import { type Binding, readBinding } from "./inbound-store";
import { canReceive } from "./session-target";
import { isSlackConnected } from "./setup-status";
import { discoverSlack, parseChannel } from "./slack-setup";
import { type Connection, listDestinations, readConnection, readDestination } from "./store";

const supervisors = commandRef<Record<string, never>, { items: { id: string; enabled: boolean }[] }>({
  extensionId: "pstdio.agents",
  id: "list",
});
const supervisorChoices = async (ctx: CommandContext) => {
  const options: { id: string; label: string }[] = [{ id: "new", label: "New session" }];
  const available = await ctx.extensions?.list();
  if (available?.extensions.some((e) => e.extensionId === "pstdio.agents" && e.enabled && e.status === "loaded")) {
    const profiles = await ctx.commands.execute(supervisors, { params: {} }).catch(() => null);
    if (profiles?.ok)
      for (const profile of profiles.value.items.filter((p) => p.enabled)) {
        options.push({
          id: `supervisor/${profile.id}`,
          label: profile.id === "project-agent" ? "Supervisor" : `Supervisor · ${profile.id}`,
        });
      }
  }
  return options;
};
const choices = async (ctx: CommandContext) => {
  const options = await supervisorChoices(ctx);
  const { value } = await readConnection(ctx.storage);
  const local = value ?? (await newSlackConnection(ctx, "").catch(() => undefined));
  if (local) {
    let cursor: string | undefined;
    do {
      const sessions = await ctx.sessions
        .query({ workspaceId: local.workspaceId, limit: 100, orderBy: "lastActivity", cursor })
        .catch(() => null);
      for (const session of sessions?.items.filter((s) => canReceive(s, local)) ?? [])
        options.push({
          id: `session/${session.id}`,
          label: `Existing session · ${session.title || "Untitled"} (${session.id.slice(0, 8)})`,
        });
      cursor = sessions?.nextCursor ?? undefined;
    } while (cursor);
  }
  return options;
};
export const targetOptions = defineCommand({
  id: "target-options",
  title: l10n("settings.targets", "Message targets"),
  params: {},
  run: (ctx) => choices(ctx),
});

export const postOptions = defineCommand({
  id: "post-options",
  title: l10n("post.options", "Saved post targets"),
  params: {},
  async run(ctx) {
    const { value: connection } = await ownerConnection(ctx);
    const options = [];
    let cursor: string | undefined;
    do {
      const page = await listDestinations(ctx.storage, cursor);
      for (const { fields } of page.records) {
        if (fields.teamId === connection.teamId && typeof fields.alias === "string")
          options.push({ id: fields.alias, label: [fields.alias, fields.channelName ?? fields.channelId].join(" · ") });
      }
      cursor = page.cursor ?? undefined;
    } while (cursor);
    return options;
  },
});
export const postTargets = params.multiSelect({
  label: l10n("sources.postTargets", "Post targets"),
  options: { command: postOptions.ref, valueField: "id", labelField: "label" },
});
export const sourceInput = {
  allow: params.text({
    label: l10n("sources.allow", "Allowed users"),
    description: l10n(
      "sources.allowHelp",
      "Paste Slack profile links or member IDs. Leave blank to allow everyone in this channel.",
    ),
  }),
  respond: params.select({
    label: l10n("settings.respond", "Respond to"),
    required: true,
    defaultValue: "threads",
    options: [
      { value: "mentions", label: "Mentions only", localizedLabel: l10n("settings.mentions", "Mentions only") },
      {
        value: "threads",
        label: "Mentions and follow-ups",
        localizedLabel: l10n("settings.threads", "Mentions and follow-ups"),
      },
    ],
  }),
  target: params.select({
    label: l10n("settings.target", "Target"),
    metadata: { confirmOnSubmit: true },
    required: true,
    options: { command: targetOptions.ref, valueField: "id", labelField: "label" },
    description: l10n(
      "sources.targetHelp",
      "An existing session shares context across threads. Supervisor uses project instructions and memory and can send routine alerts here. Everyone in the channel can see replies.",
    ),
  }),
  harness: params.harness({
    label: l10n("sources.model", "Provider and model"),
    metadata: { visibleWhen: { key: "target", equals: "new" } },
  }),
};
export const channelInput = params.text({
  required: true,
  label: l10n("sources.channel", "Slack channel"),
  description: l10n("sources.link", "Paste the channel link or ID. Invite the Slack app to this channel."),
});

const memberIds = (input: string) =>
  input
    .trim()
    .split(/[\s,]+/)
    .map((value) => {
      const link = /^https:\/\/[a-z0-9-]+\.slack\.com\/team\/([UW][A-Z0-9]+)\/?(?:\?.*)?$/.exec(value);
      return link?.[1] ?? value;
    })
    .join(",");

// Scope the dialog to a specific installation and source, without exposing internal revisions.
export const sourceSnapshot = (connection: Connection, binding?: Binding) =>
  Bun.CryptoHasher.hash(
    "sha256",
    JSON.stringify([
      connection.teamId,
      connection.inboundAppId,
      connection.workspaceId,
      connection.deviceId,
      connection.generation,
      binding?.channelId,
      binding?.generation,
    ]),
    "hex",
  );
const checkSource = async (ctx: CommandContext, channel: string, snapshot: string, editing: boolean) => {
  const { channelId, teamId } = parseChannel(channel.trim());
  if (!channelId) throw new Error("Paste a Slack channel link or ID.");
  const { record, value: connection } = await ownerConnection(
    ctx,
    editing ? "Reconnect Slack to manage this source." : connectBeforeAdding,
  );
  if (!editing && !(await isSlackConnected(ctx, connection))) throw new Error(connectBeforeAdding);
  if (teamId && teamId !== connection.teamId) throw new Error("Select a channel in the connected Slack workspace.");
  const { value: binding } = await readBinding(ctx.storage, channelId);
  const current = currentSource(connection, binding);
  if ((editing && !current) || snapshot !== sourceSnapshot(connection, editing ? current : undefined))
    throw new Error("Slack or this source changed. Reopen Slack settings.");
  if (!editing && current) throw new Error("This channel is already a source. Edit it instead.");
  return {
    connection,
    channelId,
    current,
    common: { channelId, generation: binding?.generation, connectionRevision: record.revision },
  };
};
const snapshot = params.text({ required: true });
export const saveSource = defineCommand({
  id: "save-source",
  title: l10n("sources.save", "Save source"),
  requiresOwnerConfirmation: true,
  params: { snapshot, postTargets, editing: params.boolean(), channel: channelInput, ...sourceInput },
  async run(ctx, { channel, snapshot, editing, target, harness, respond, allow, postTargets }) {
    const { connection, current, common, channelId } = await checkSource(ctx, channel, snapshot, !!editing);
    if (!connection.inboundAppId) throw new Error("Connect Slack with an app token to receive messages.");
    // configureSource checks an existing session by ID, even if it is absent from the picker.
    if (
      target !== "new" &&
      !target.startsWith("session/") &&
      !(await supervisorChoices(ctx)).some((option) => option.id === target)
    )
      throw new Error("The selected target is no longer available.");
    if (target === "new" && !harness?.harnessId) throw new Error("Choose a provider and model for new sessions.");
    const senderIds = allow?.trim() ? memberIds(allow) : "";
    if (allow?.trim() && !senderIds.replaceAll(",", ""))
      throw new Error("Enter Slack member IDs or leave the field blank.");
    const destination = (await readDestination(ctx.storage, "default")).value;
    let channelName = current?.channelName;
    if (destination?.channelId === channelId && destination.teamId === connection.teamId)
      channelName ??= destination.channelName;
    if (!editing && !(destination?.teamId === connection.teamId && destination.channelId === channelId)) {
      const details = await discoverSlack(ctx, channelId);
      if (details.teamId !== connection.teamId || details.appId !== connection.inboundAppId)
        throw new Error("The Slack workspace or app changed. Reconnect Slack.");
      channelName = details.channelName;
    }
    await validateTargets(ctx, editing, postTargets);
    await configureSource(
      ctx,
      {
        ...common,
        senderIds,
        mentionsOnly: respond === "mentions",
        replyMode: current?.replyMode,
        ...(target === "new" ? { harnessId: harness?.harnessId, model: harness?.model } : {}),
        ...(target.startsWith("supervisor/") ? { agentId: target.slice("supervisor/".length) } : {}),
        ...(target.startsWith("session/") ? { sessionId: target.slice("session/".length) } : {}),
      },
      {
        channelName,
        postTargets,
        allowEveryone: !allow?.trim(),
        options: target === "new" ? harness?.params : undefined,
      },
    );
  },
});
export const removeSource = defineCommand({
  id: "remove-source",
  title: l10n("sources.remove", "Remove source"),
  requiresOwnerConfirmation: true,
  params: { channel: channelInput, snapshot },
  async run(ctx, { channel, snapshot }) {
    const { common } = await checkSource(ctx, channel, snapshot, true);
    await inboundCommands.disableBinding.run(ctx, common);
  },
});

async function validateTargets(ctx: CommandContext, editing?: boolean, postTargets?: string[]) {
  if (postTargets?.length) {
    if (!editing) throw new Error("Edit a saved source to add post targets.");
    const options = await postOptions.run(ctx, {});
    if (postTargets.some((alias) => !options.some((option) => option.id === alias)))
      throw new Error("Choose a saved destination.");
  }
}
