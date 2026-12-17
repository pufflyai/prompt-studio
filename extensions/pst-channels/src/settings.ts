import {
  type ControlsApplyInput,
  type ControlsQueryParams,
  type ControlsQueryResult,
  defineSettingsPanel,
  defineSettingsSection,
  defineView,
  type ExtensionContextBase,
  eventRef,
  l10n,
  workbenchSlots,
} from "@pstdio/sdk/extensions";
import french from "../l10n/fr.json" with { type: "json" };
import { changeSlackWorkspace, newSlackConnection, onAssignedDevice, startConnection, stop } from "./connection";
import { slackTokenVariable } from "./gateway-protocol";

import { settingsActions, sourceSettings } from "./settings-actions";
import { alertStatus } from "./setup-status";
import { slackAppTokenVariable } from "./slack-ingress";
import { discoverSlack, type SlackDetails } from "./slack-setup";
import { type Connection, channelsChanged, type Health, readConnection, writeConnection } from "./store";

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
      l10n("settings.wrongWorkspace", "This bot belongs to another workspace. Disconnect and check the bot token."),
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
  if (value.health === "verified" && !value.inboundAppId) return t(l10n("settings.sendOnly", "Sending only"));
  return status[value.health];
};

const setupFields = async (
  ctx: ExtensionContextBase,
  t: ReturnType<typeof labels>,
  value: Connection,
  sourceCount: number | undefined,
  supportsCredentials?: boolean,
) => {
  if (value.health !== "verified") return [];
  const supervisorAlerts = await alertStatus(ctx, value);
  const replyGuidance = () => {
    if (!value.inboundAppId)
      return supportsCredentials
        ? t(
            l10n(
              "settings.addAppToken",
              "To receive messages, disconnect Slack and save. Enter the Socket Mode app token, reconnect and save.",
            ),
          )
        : t(
            l10n(
              "settings.sendOnlyLegacy",
              "To receive messages, set CHANNELS_SLACK_APP_TOKEN before launch and grant access in Extensions. Reconnect Slack.",
            ),
          );
    if (sourceCount === undefined)
      return t(l10n("settings.sourcesUnavailable", "Cannot load Slack sources. Reopen Slack settings to try again."));
    if (sourceCount > 0)
      return t(
        l10n(
          "settings.testSource",
          "Check Slack event subscriptions and channel read permissions. Mention the app from an allowed account to test replies.",
        ),
      );
    return t(
      l10n(
        "settings.addSource",
        "Check Slack event subscriptions and channel read permissions, then choose Add source. For Supervisor, first approve the channel in Supervisor → Instructions → Channels.",
      ),
    );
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
      l10n("settings.alertsUnavailable", "Cannot verify alert approval. Check Supervisor on this device."),
    ),
  };
  // Keep each instruction in one wrapping cell. Compact settings truncate separate labels.
  return [
    {
      type: "readOnly" as const,
      id: "defaultReplies",
      name: "",
      value: replyGuidance(),
    },
    {
      type: "readOnly" as const,
      id: "supervisorAlerts",
      name: "",
      value: alerts[supervisorAlerts],
    },
  ];
};

const stale = "Slack settings changed. Reopen Slack and try again.";
const workspaceDetails = (connection: Connection, details: SlackDetails): Connection => {
  const { inboundAppId: _app, teamName: _name, ...base } = connection;
  return {
    ...base,
    ...(details.appId ? { inboundAppId: details.appId } : {}),
    ...(details.teamName ? { teamName: details.teamName } : {}),
  };
};

type SettingsResult = ControlsQueryResult & {
  credentialFields?: Record<string, string>;
  actionBindings: Awaited<ReturnType<typeof sourceSettings>>["actionBindings"];
};
const form = defineView({
  id: "settings",
  title: "Slack",
  icon: "Slack",
  body: {
    kind: "controls",
    refreshEvents: [channelsChanged, eventRef({ extensionId: "pstdio.agents", id: "changed" })],
    async query(
      ctx,
      input?: ControlsQueryParams & { supportsCredentialFields?: boolean; locale?: string },
    ): Promise<SettingsResult> {
      const { record, value } = await readConnection(ctx.storage);
      const t = labels(input?.locale);
      const enabled = value?.desired ?? true;
      const locked = Boolean(value?.desired || value?.runId);
      const sources = await sourceSettings(ctx, value, t).catch(() => null);
      return {
        ...(input?.supportsCredentialFields && !locked
          ? {
              credentialFields: {
                [slackTokenVariable]: t(l10n("settings.botToken", "Slack bot token")),
                [slackAppTokenVariable]: t(l10n("settings.appToken", "App token (to receive messages)")),
              },
            }
          : {}),
        actionBindings: sources?.actionBindings ?? [],
        groups: [
          {
            id: "connection",
            title: value?.teamName ?? t(l10n("sources.workspace", "Workspace")),
            description: connectionSummary(t, value, input?.supportsCredentialFields),
            params: value
              ? [
                  {
                    id: "enabled",
                    type: "boolean",
                    name: t(l10n("settings.enabled", "Connect to Slack")),
                    defaultValue: enabled,
                  },
                  ...(await setupFields(ctx, t, value, sources?.groups.length, input?.supportsCredentialFields)),
                ]
              : [],
          },
          ...(sources?.groups ?? []),
        ],
        values: { revision: record.revision, enabled },
      };
    },
    async onApply(ctx, { values, validateOnly }: ControlsApplyInput & { validateOnly?: boolean }) {
      const { record, value } = await readConnection(ctx.storage);
      if (record.revision !== values.revision) throw new Error(stale);
      const enabled = !value || values.enabled === true;
      if (!enabled && !validateOnly) {
        if (value?.desired || value?.runId) await stop(ctx, record.revision);
        return;
      }
      if (value) await onAssignedDevice(ctx, value);
      if (validateOnly) {
        if (value?.desired || value?.runId)
          throw new Error("Clear the token fields, turn Slack off and save. Then reconnect with the new tokens.");
        if (!value) await newSlackConnection(ctx, "");
        return;
      }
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
    },
  },
});
export const channelSettings = { ...form, body: { ...form.body, toolbarActions: settingsActions } };
export const channelsSection = defineSettingsSection({
  id: "channels",
  title: l10n("views.title", "Channels"),
  order: 50,
  submenuIcon: "MessagesSquare",
});
export const settingsPanel = defineSettingsPanel({
  id: "slack",
  view: channelSettings.ref,
  slot: workbenchSlots.projectSettings,
  section: channelsSection.ref,
});
