import {
  type ControlsApplyInput,
  type ControlsQueryParams,
  type ControlsQueryResult,
  defineCommand,
  defineSettingsSection,
  defineView,
  type ExtensionContextBase,
  eventRef,
  l10n,
  params,
} from "@pstdio/sdk/extensions";
import french from "../l10n/fr.json" with { type: "json" };
import { changeSlackWorkspace, newSlackConnection, onAssignedDevice, startConnection, stop } from "./connection";
import { slackTokenVariable } from "./gateway-protocol";

import { sourceSettings } from "./settings-actions";
import { alertStatus, readConnectionStatus } from "./setup-status";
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
    provider_unavailable: t(
      l10n("providers.unavailable", "Install and enable a compatible Slack for Channels extension."),
    ),
    offline: t(l10n("settings.offline", "Offline")),
  };
  if (!supportsCredentials && (!value || value.health === "credential_unavailable"))
    return t(l10n("settings.oldHost", "Update Prompt Studio to enter Slack tokens here."));
  if (!value) return t(l10n("settings.connect", "Connect a workspace"));
  if (!value.desired) return status.stopped;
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
        : t(l10n("settings.sendOnlyLegacy", "Update Prompt Studio to enter the Socket Mode app token here."));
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
        "Check Slack event subscriptions and channel read permissions, then choose Add source. Saving a Supervisor source lets allowed senders use its instructions and project memory. Everyone in the thread can read replies.",
      ),
    );
  };
  const alerts = {
    off: t(
      l10n(
        "settings.alertsOff",
        "Save a source with Supervisor as its target to receive routine alerts. If Supervisor is already selected, save the source again.",
      ),
    ),
    active: t(
      l10n("settings.alertsActive", "Supervisor routine alerts use the default or only matching Slack source."),
    ),
    paused: t(l10n("settings.alertsPaused", "Supervisor is off. Turn it on to resume routine alerts.")),
    pending: t(l10n("settings.alertsPending", "Supervisor alerts will resume when the source finishes updating.")),
    stale: t(
      l10n("settings.alertsStale", "Supervisor has changed. Edit the source and save the current Supervisor target."),
    ),
    ambiguous: t(
      l10n("settings.alertsAmbiguous", "Choose a default Supervisor destination to receive routine alerts."),
    ),
    unavailable: t(l10n("settings.alertsUnavailable", "Cannot load Supervisor sources. Reopen Slack settings.")),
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
export const channelSettings = defineView({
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
      const { record, value } = await readConnectionStatus(ctx);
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
export const channelsSection = defineSettingsSection({
  id: "channels",
  title: l10n("views.title", "Channels"),
  order: 50,
  submenuIcon: "MessagesSquare",
});

export const settingsQuery = defineCommand({
  id: "settings-query",
  title: l10n("providers.query", "Read channel settings"),
  params: { input: params.json({ required: true }) },
  run(ctx, { input }) {
    return channelSettings.body.query(ctx, input as ControlsQueryParams);
  },
});
export const settingsApply = defineCommand({
  id: "settings-apply",
  title: l10n("providers.apply", "Apply channel settings"),
  params: { input: params.json({ required: true }) },
  run(ctx, { input }) {
    return channelSettings.body.onApply(ctx, input as ControlsApplyInput);
  },
});
