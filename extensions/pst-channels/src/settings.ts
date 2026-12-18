import {
  type ControlsApplyInput,
  type ControlsQueryParams,
  type ControlsQueryResult,
  defineSettingsPanel,
  defineSettingsSection,
  defineView,
  eventRef,
  l10n,
  workbenchSlots,
} from "@pstdio/sdk/extensions";
import french from "../l10n/fr.json" with { type: "json" };
import { changeSlackWorkspace, newSlackConnection, onAssignedDevice, startConnection, stop } from "./connection";
import { slackTokenVariable } from "./gateway-protocol";

import { settingsActions, sourceSettings } from "./settings-actions";
import { readConnectionStatus } from "./setup-status";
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
  if (!supportsCredentials && (!value || value.health === "credential_unavailable"))
    return t(l10n("settings.oldHost", "Update Prompt Studio to enter Slack tokens here."));
  if (!value) return t(l10n("settings.connect", "Connect a workspace"));
  if (!value.desired) return status.stopped;
  if (value.health === "verified" && !value.inboundAppId) return t(l10n("settings.sendOnly", "Sending only"));
  return status[value.health];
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
