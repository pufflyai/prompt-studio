import {
  type ControlsApplyInput,
  type ControlsQueryParams,
  type ControlsQueryResult,
  defineSettingsPanel,
  defineView,
  type ExtensionContextBase,
  l10n,
  workbenchSlots,
} from "@pstdio/sdk/extensions";
import french from "../l10n/fr.json" with { type: "json" };
import { changeSlackWorkspace, newSlackConnection, onAssignedDevice, startConnection, stop } from "./connection";
import { slackTeamId, slackTokenVariable } from "./gateway-protocol";
import { readBinding } from "./inbound-store";
import { settingsActions } from "./settings-actions";
import { slackAppTokenVariable } from "./slack-ingress";
import { discoverSlack, parseChannel, type SlackDetails } from "./slack-setup";
import { type Connection, channelsChanged, type Health, readConnection, readDestination } from "./store";

const labels = (locale?: string) => {
  const bundle: Record<string, string> = /^fr(?:-|$)/i.test(locale ?? "") ? french : {};
  return (label: ReturnType<typeof l10n>) => bundle[label.$l10n] ?? label.default ?? label.$l10n;
};
const connectionSummary = (t: ReturnType<typeof labels>, value?: Connection, supportsCredentials?: boolean) => {
  const status: Record<Health, string> = {
    stopped: t(l10n("settings.off", "Off")),
    queued: t(l10n("settings.connecting", "Connecting…")),
    starting: t(l10n("settings.connecting", "Connecting…")),
    verified: t(l10n("settings.connected", "Connected")),
    credential_unavailable: t(
      l10n("settings.credentialUnavailable", "Disconnect Slack and save. Check the tokens before reconnecting."),
    ),
    wrong_workspace: t(
      l10n(
        "settings.wrongWorkspace",
        "This bot belongs to another workspace. Disconnect and check the channel link and bot token.",
      ),
    ),
    workspace_unavailable: t(
      l10n("settings.unavailable", "Open the project folder on the device where you connected Slack."),
    ),
    offline: t(l10n("settings.offline", "Offline")),
  };
  if (!supportsCredentials && value?.health === "credential_unavailable")
    return t(
      l10n(
        "settings.oldHost",
        "Turn Slack off and save. Update Prompt Studio to enter tokens here, or set the Slack environment variables before launch and grant access in Extensions. Then turn Slack on and save.",
      ),
    );
  if (!value) return t(l10n("settings.connect", "Connect a workspace"));
  if (value.health === "verified" && !value.inboundAppId)
    return t(l10n("settings.sendOnly", "Sending only. Reconnect with an app token to receive messages."));
  return status[value.health];
};
const alias = "default";
const stale = "Slack settings changed. Reopen Channels and try again.";

const readSettings = async (ctx: ExtensionContextBase) => {
  const { record, value } = await readConnection(ctx.storage);
  const destination = await readDestination(ctx.storage, alias);
  const teamId = value?.teamId ?? "";
  const channelId = destination.value?.teamId === teamId ? destination.value.channelId : "";
  return { record, value, destination, teamId, channelId };
};

const checkIds = async (
  ctx: ExtensionContextBase,
  saved: Awaited<ReturnType<typeof readSettings>>,
  teamId: string,
  channelId: string,
) => {
  const { value } = saved;
  if (value) await onAssignedDevice(ctx, value);
  if (value && value.teamId !== teamId && (value.desired || value.runId))
    throw new Error("Turn off Slack before changing the workspace.");
  if (!channelId && teamId !== saved.teamId && saved.destination.value?.teamId === teamId)
    throw new Error(
      `Enter the previous default channel ${saved.destination.value.channelId} or choose another channel.`,
    );
  if (saved.channelId && teamId !== saved.teamId && saved.channelId === channelId)
    throw new Error("Choose a channel in the new workspace or clear the channel ID.");
  if (saved.channelId && !channelId && teamId === saved.teamId)
    throw new Error("Enter a replacement channel ID to change the default destination.");
};

const checkCredentialEdit = async (
  ctx: ExtensionContextBase,
  saved: Awaited<ReturnType<typeof readSettings>>,
  teamId: string,
) => {
  if (saved.value) {
    await onAssignedDevice(ctx, saved.value);
    if (saved.value.desired || saved.value.runId)
      throw new Error(
        "Clear the token fields, turn Slack off and save. Then enter the new tokens, turn Slack on and save.",
      );
  } else await newSlackConnection(ctx, teamId);
};

const withDetails = (connection: Connection, details?: SlackDetails): Connection => {
  if (!details) return connection;
  const { inboundAppId: _app, teamName: _name, ...base } = connection;
  return {
    ...base,
    ...(details.appId ? { inboundAppId: details.appId } : {}),
    ...(details.teamName ? { teamName: details.teamName } : {}),
  };
};

const saveIds = async (
  ctx: ExtensionContextBase,
  saved: Awaited<ReturnType<typeof readSettings>>,
  teamId: string,
  channelId: string,
  details?: SlackDetails,
) => {
  const { record, value, destination } = saved;
  // Save both IDs together. Only a new audience invalidates grants for the default destination.
  const base = value ? changeSlackWorkspace(value, teamId) : await newSlackConnection(ctx, teamId);
  const connection = withDetails(base, details);
  const sameAudience = saved.teamId === teamId && saved.channelId === channelId;
  // A group that creates a destination cannot use commitIfCurrent. Write the
  // root JSON pointer so a concurrent Start also conflicts with a workspace edit.
  const connectionEdit = { recordId: record.recordId, expectedRevision: record.revision, set: { "": connection } };
  const channelEdit = {
    recordId: destination.record.recordId,
    expectedRevision: destination.record.revision,
    replace: {
      ...(sameAudience ? destination.value : { audienceRevision: ctx.storage.ids.create() }),
      schema: 1,
      alias,
      teamId,
      channelId,
      ...(details?.channelName ? { channelName: details.channelName } : {}),
    },
  };
  const group = {
    operationId: ctx.storage.ids.create(),
    edits:
      channelId && (!sameAudience || (details?.channelName && details.channelName !== destination.value?.channelName))
        ? [connectionEdit, channelEdit]
        : [connectionEdit],
  };
  const outcome =
    record.exists && (!channelId || destination.record.exists)
      ? await ctx.storage.records.commitIfCurrent(group)
      : await ctx.storage.records.commit(group);
  if (!outcome || outcome.state === "refused" || outcome.state === "needs-attention") throw new Error(stale);
  await ctx.events.emit(channelsChanged, { section: "connections" });
  const current = await readConnection(ctx.storage);
  if (
    current.value?.teamId !== teamId ||
    current.value.generation !== connection.generation ||
    current.value.desired !== connection.desired
  )
    throw new Error(stale);
  return current;
};

const activeBinding = async (ctx: ExtensionContextBase, value: Connection | undefined, channelId: string) => {
  const binding = value?.inboundAppId && channelId ? (await readBinding(ctx.storage, channelId)).value : undefined;
  const active =
    binding?.enabled &&
    binding.teamId === value?.teamId &&
    binding.appId === value?.inboundAppId &&
    binding.workspaceId === value?.workspaceId;

  return active ? binding : undefined;
};
const targetLabel = async (
  ctx: ExtensionContextBase,
  t: ReturnType<typeof labels>,
  binding: Awaited<ReturnType<typeof activeBinding>>,
) => {
  if (!binding) return t(l10n("settings.targetOff", "No target"));
  if (binding.agentTarget) return "Supervisor";
  if (binding.sessionId)
    return (
      (await ctx.sessions.get(binding.sessionId).catch(() => null))?.title ??
      t(l10n("settings.existing", "Existing session"))
    );
  return t(l10n("settings.new", "New session per thread"));
};
const validateEdit = async (
  ctx: ExtensionContextBase,
  values: ControlsApplyInput["values"],
  saved: Awaited<ReturnType<typeof readSettings>>,
  enabled: boolean,
) => {
  const parsed = parseChannel(String(values.channelId ?? "").trim());
  const channelId = parsed.channelId;
  const teamId = parsed.teamId ?? String(values.teamId ?? "").trim();
  const discover = enabled && !saved.value?.desired && (!teamId || values.discover === true);
  if (!channelId && discover) throw new Error("Paste a Slack channel link.");
  if ((!discover || teamId) && !slackTeamId.test(teamId))
    throw new Error("Enter a Slack workspace ID beginning with T.");
  if (saved.channelId && saved.channelId !== channelId) {
    const { value } = await readBinding(ctx.storage, saved.channelId);
    if (value?.enabled || value?.pendingRetirement?.enableAfterRetirement)
      throw new Error("Choose Off as the current target before changing channels.");
  }
  if (teamId && (teamId !== saved.teamId || channelId !== saved.channelId))
    await checkIds(ctx, saved, teamId, channelId);

  return { channelId, expectedTeam: parsed.teamId, initialTeam: teamId, discover };
};
const form = defineView({
  id: "settings",
  title: l10n("views.title", "Channels"),
  icon: "message-square",
  body: {
    kind: "controls",
    refreshEvents: [channelsChanged],
    async query(
      ctx,
      input?: ControlsQueryParams & { supportsCredentialFields?: boolean; locale?: string },
    ): Promise<ControlsQueryResult & { credentialFields?: Record<string, string> }> {
      const { record, value, destination, teamId, channelId } = await readSettings(ctx);
      const t = labels(input?.locale);
      const enabled = value?.desired ?? true;
      const binding = await activeBinding(ctx, value, channelId);
      const active = !!binding;
      const status = connectionSummary(t, value, input?.supportsCredentialFields);
      const target = await targetLabel(ctx, t, binding);
      const response = binding?.mentionsOnly
        ? t(l10n("settings.mentions", "Mentions only"))
        : t(l10n("settings.threads", "Mentions and follow-ups"));
      const channelName = channelId && destination.value?.channelName;
      const displayChannel = channelName ? `#${channelName}` : channelId;
      const locked = Boolean(value?.desired || value?.runId);
      return {
        ...(input?.supportsCredentialFields && !locked
          ? {
              credentialFields: {
                [slackTokenVariable]: t(l10n("settings.botToken", "Slack bot token")),
                [slackAppTokenVariable]: t(l10n("settings.appToken", "App token (to receive messages)")),
              },
            }
          : {}),
        groups: [
          {
            id: "slack",
            title: "Slack",
            collapsible: true,
            defaultCollapsed: !value && !input?.supportsCredentialFields,
            description: [
              status,
              value?.teamName,
              locked ? displayChannel : undefined,
              locked && channelId && value?.inboundAppId ? target : undefined,
            ]
              .filter(Boolean)
              .join(" · "),
            params: [
              ...(!locked || !channelId
                ? [
                    {
                      id: "channelId",
                      type: "text" as const,
                      name: t(l10n("settings.channel", "Channel")),
                      defaultValue: channelId,
                      singleLine: true,
                      description: t(
                        l10n("settings.channelHint", "Paste a Slack channel link. Invite the app to that channel."),
                      ),
                    },
                  ]
                : []),
              ...(active && locked
                ? [
                    {
                      id: "respond",
                      type: "text" as const,
                      name: t(l10n("settings.respond", "Respond to")),
                      readOnly: true,
                      singleLine: true,
                      defaultValue: response,
                    },
                    {
                      id: "allow",
                      type: "text" as const,
                      name: t(l10n("settings.allow", "Allow")),
                      readOnly: true,
                      singleLine: true,
                      defaultValue: binding.senderIds.join(", "),
                    },
                  ]
                : []),
              ...(value
                ? [
                    {
                      id: "enabled",
                      type: "boolean" as const,
                      name: t(l10n("settings.enabled", "Connect to Slack")),
                      defaultValue: enabled,
                    },
                  ]
                : []),
            ],
          },
        ],
        values: {
          discover: Boolean(input?.supportsCredentialFields),
          teamId,
          channelId,
          enabled,
          ...(active && locked ? { allow: binding.senderIds.join(", "), respond: response } : {}),
          revision: record.revision,
          destinationRevision: destination.record.revision,
        },
      };
    },
    async onApply(ctx, { values, validateOnly }: ControlsApplyInput & { validateOnly?: boolean }) {
      const saved = await readSettings(ctx);
      if (saved.record.revision !== values.revision || saved.destination.record.revision !== values.destinationRevision)
        throw new Error(stale);
      const enabled = !saved.value || values.enabled === true;
      const { channelId, expectedTeam, discover, initialTeam } = await validateEdit(ctx, values, saved, enabled);
      let teamId = initialTeam;
      if (validateOnly) return checkCredentialEdit(ctx, saved, teamId);
      let details: SlackDetails | undefined;
      if (discover) {
        await checkCredentialEdit(ctx, saved, teamId);
        details = await discoverSlack(ctx, channelId);
        if (expectedTeam && details.teamId !== expectedTeam)
          throw new Error("The channel and bot belong to different Slack workspaces.");
        teamId = details.teamId;
        await checkIds(ctx, saved, teamId, channelId);
      }
      const changed = teamId !== saved.teamId || channelId !== saved.channelId;
      const current = changed || details ? await saveIds(ctx, saved, teamId, channelId, details) : saved;
      if (current.value?.desired === enabled) return;
      if (enabled) await startConnection(ctx, current.record.revision);
      else await stop(ctx, current.record.revision);
    },
  },
});

// The published SDK types predate controls toolbar actions (host API 0.6.7).
export const channelSettings = {
  ...form,
  body: { ...form.body, toolbarActions: settingsActions },
};

export const settingsPanel = defineSettingsPanel({
  id: "channels",
  view: channelSettings.ref,
  slot: workbenchSlots.projectSettings,
});
