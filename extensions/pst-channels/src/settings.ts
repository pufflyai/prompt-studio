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
import { slackChannelId, slackTeamId, slackTokenVariable } from "./gateway-protocol";
import { setupStatus } from "./setup-status";
import { slackAppTokenVariable } from "./slack-ingress";
import { type Connection, channelsChanged, type Health, readConnection, readDestination } from "./store";

const labels = (locale?: string) => {
  const bundle: Record<string, string> = /^fr(?:-|$)/i.test(locale ?? "") ? french : {};
  return (label: ReturnType<typeof l10n>) => bundle[label.$l10n] ?? label.default ?? label.$l10n;
};
const connectionSummary = (t: ReturnType<typeof labels>, value?: Connection, supportsCredentials?: boolean) => {
  const status: Record<Health, string> = {
    verified: t(l10n("settings.connected", "Connected")),
    stopped: t(l10n("settings.off", "Off")),
    queued: t(l10n("settings.connecting", "Connecting…")),
    starting: t(l10n("settings.connecting", "Connecting…")),
    credential_unavailable: t(
      l10n(
        "settings.credentialUnavailable",
        "Turn Slack off and save with both token fields blank. Then enter your tokens, turn Slack on and save.",
      ),
    ),
    wrong_workspace: t(
      l10n(
        "settings.wrongWorkspace",
        "The bot belongs to another workspace. Turn Slack off and save. Correct the workspace ID, turn Slack on and save.",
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
  return status[value.health];
};

const setupFields = async (
  ctx: ExtensionContextBase,
  t: ReturnType<typeof labels>,
  value?: Connection,
  supportsCredentials?: boolean,
) => {
  if (value?.health !== "verified") return [];
  const { defaultReplies, supervisorAlerts } = await setupStatus(ctx, value);
  const replies = {
    send_only: supportsCredentials
      ? t(
          l10n(
            "settings.sendOnly",
            "Sending only. Turn Slack off and save. While off, save the Socket Mode app token. In Open Slack tools → Connections, configure inbound with the Slack app ID and restart.",
          ),
        )
      : t(
          l10n(
            "settings.sendOnlyLegacy",
            "Sending only. Turn Slack off and save. Set CHANNELS_SLACK_APP_TOKEN before launch and grant access in Extensions. In Open Slack tools → Connections, configure inbound with the Slack app ID and restart.",
          ),
        ),
    no_default: t(
      l10n(
        "settings.noDefault",
        "Save a channel ID below to select a default. Check existing channels in Open Slack tools → Bindings.",
      ),
    ),
    needs_binding: t(
      l10n(
        "settings.needsBinding",
        "To enable replies in the default channel, use Open Slack tools → Bindings. For Supervisor, first approve the channel in Supervisor → Instructions → Channels.",
      ),
    ),
    bound: t(l10n("settings.bound", "Default channel binding saved. Test from an allowed account.")),
  };
  const alerts = {
    off: t(
      l10n(
        "settings.alertsOff",
        "Supervisor alerts are off. Run “Approve Supervisor alerts in Slack” from the command palette.",
      ),
    ),
    approved: t(l10n("settings.alertsApproved", "Supervisor alerts are approved for one routine.")),
    needs_review: t(
      l10n(
        "settings.alertsReview",
        "Alerts need review. Check the routine and destination, then run “Approve Supervisor alerts in Slack” again.",
      ),
    ),
    paused: t(
      l10n("settings.alertsPaused", "Supervisor or its routine is paused. Resume it and review alert approval."),
    ),
    unavailable: t(
      l10n("settings.alertsUnavailable", "Cannot verify the approved routine. Check Supervisor on this device."),
    ),
  };
  // Keep each instruction in one wrapping cell. Compact settings truncate separate labels.
  return [
    {
      type: "readOnly" as const,
      id: "defaultReplies",
      name: "",
      value: replies[defaultReplies],
    },
    {
      type: "readOnly" as const,
      id: "supervisorAlerts",
      name: "",
      value: alerts[supervisorAlerts],
    },
  ];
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

const saveIds = async (
  ctx: ExtensionContextBase,
  saved: Awaited<ReturnType<typeof readSettings>>,
  teamId: string,
  channelId: string,
) => {
  const { record, value, destination } = saved;
  // Save both IDs together. Only a new audience invalidates grants for the default destination.
  const connection = value ? changeSlackWorkspace(value, teamId) : await newSlackConnection(ctx, teamId);
  // A group that creates a destination cannot use commitIfCurrent. Write the
  // root JSON pointer so a concurrent Start also conflicts with a workspace edit.
  const connectionEdit = { recordId: record.recordId, expectedRevision: record.revision, set: { "": connection } };
  const channelEdit = {
    recordId: destination.record.recordId,
    expectedRevision: destination.record.revision,
    replace: { schema: 1, alias, teamId, channelId, audienceRevision: ctx.storage.ids.create() },
  };
  const group = {
    operationId: ctx.storage.ids.create(),
    edits: channelId ? [connectionEdit, channelEdit] : [connectionEdit],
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

export const channelSettings = defineView({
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
      return {
        ...(input?.supportsCredentialFields
          ? {
              credentialFields: {
                [slackTokenVariable]: t(l10n("settings.botToken", "Slack bot token")),
                [slackAppTokenVariable]: t(l10n("settings.appToken", "Socket Mode app token (for incoming messages)")),
              },
            }
          : {}),
        groups: [
          {
            id: "slack",
            title: "Slack",
            collapsible: true,
            defaultCollapsed: !value && !input?.supportsCredentialFields,
            description: connectionSummary(t, value, input?.supportsCredentialFields),
            params: [
              ...(await setupFields(ctx, t, value, input?.supportsCredentialFields)),
              {
                id: "teamId",
                type: "text",
                name: t(l10n("settings.workspace", "Workspace ID")),
                defaultValue: teamId,
                singleLine: true,
                readOnly: Boolean(value?.desired || value?.runId),
                description:
                  !value || value.inboundAppId
                    ? t(l10n("settings.idHint", "Use the ID beginning with T."))
                    : t(
                        l10n(
                          "settings.inbound",
                          "To receive messages, turn Slack off and save. In Open Slack tools, configure Slack inbound and restart. For Supervisor, approve the channel in Supervisor → Instructions → Channels before adding a binding.",
                        ),
                      ),
              },
              {
                id: "channelId",
                type: "text",
                name: channelId
                  ? t(l10n("settings.channel", "Channel ID"))
                  : t(l10n("settings.optional", "Channel ID (optional)")),
                defaultValue: channelId,
                singleLine: true,
                description: t(
                  l10n("settings.default", "Use a Slack channel or DM ID to save it as the default destination."),
                ),
              },
              ...(value
                ? [
                    {
                      id: "enabled",
                      type: "boolean" as const,
                      name: t(l10n("settings.enabled", "Enabled")),
                      defaultValue: enabled,
                    },
                  ]
                : []),
            ],
          },
        ],
        values: {
          teamId,
          channelId,
          enabled,
          revision: record.revision,
          destinationRevision: destination.record.revision,
        },
      };
    },
    async onApply(ctx, { values, validateOnly }: ControlsApplyInput & { validateOnly?: boolean }) {
      const teamId = String(values.teamId ?? "").trim();
      const channelId = String(values.channelId ?? "").trim();
      if (!slackTeamId.test(teamId)) throw new Error("Enter a Slack workspace ID beginning with T.");
      if (channelId && !slackChannelId.test(channelId))
        throw new Error("Enter a Slack channel ID beginning with C, D or G.");
      const saved = await readSettings(ctx);
      if (saved.record.revision !== values.revision || saved.destination.record.revision !== values.destinationRevision)
        throw new Error(stale);
      const enabled = !saved.value || values.enabled === true;
      const changed = teamId !== saved.teamId || channelId !== saved.channelId;
      if (changed) await checkIds(ctx, saved, teamId, channelId);
      if (validateOnly) return checkCredentialEdit(ctx, saved, teamId);
      const current = changed ? await saveIds(ctx, saved, teamId, channelId) : saved;
      if (current.value?.desired === enabled) return;
      if (enabled) await startConnection(ctx, current.record.revision);
      else await stop(ctx, current.record.revision);
    },
  },
});

export const settingsPanel = defineSettingsPanel({
  id: "channels",
  view: channelSettings.ref,
  slot: workbenchSlots.projectSettings,
});
