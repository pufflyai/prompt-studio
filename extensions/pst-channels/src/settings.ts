import {
  type ControlsApplyInput,
  type ControlsQueryParams,
  type ControlsQueryResult,
  defineCommand,
  defineSettingsSection,
  eventRef,
  l10n,
  params,
} from "@pstdio/sdk/extensions";
import { defineComponentView } from "@pstdio/sdk/extensions/components";
import french from "../l10n/fr.json" with { type: "json" };
import { newSlackConnection, onAssignedDevice } from "./connection";
import { connect, disconnect, stale } from "./connection-edit";
import { slackTokenVariable } from "./gateway-protocol";
import { controlsPresentation } from "./presentations";
import { sourceSettings } from "./settings-actions";
import { readConnectionStatus } from "./setup-status";
import { slackAppTokenVariable } from "./slack-ingress";
import { type Connection, channelsChanged, type Health, readConnection } from "./store";

const labels = (locale?: string) => {
  const bundle: Record<string, string> = /^fr(?:-|$)/i.test(locale ?? "") ? french : {};
  return (label: ReturnType<typeof l10n>) => bundle[label.$l10n] ?? label.default ?? label.$l10n;
};
const connectionSummary = (t: ReturnType<typeof labels>, value?: Connection, supportsCredentials?: boolean) => {
  const status: Record<Health, string> = {
    stopped: t(l10n("settings.off", "Off")),
    queued: t(l10n("settings.connecting", "Connecting…")),
    starting: t(l10n("settings.connecting", "Connecting…")),
    verified: `✓ ${t(l10n("settings.connected", "Connected"))}`,
    credential_unavailable: t(
      l10n(
        "settings.credentialUnavailable",
        "Slack can’t verify access. Unlock the credential store, check the bot’s users:read permission and reinstall the Slack app if permissions changed. Use Edit connection to save the tokens again.",
      ),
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
  if (value?.editing && value.runId)
    return t(l10n("settings.editInterrupted", "Slack couldn’t disconnect. Turn Connect off and save to try again."));
  if (!supportsCredentials && (!value || value.health === "credential_unavailable"))
    return t(l10n("settings.oldHost", "Update Prompt Studio to enter Slack tokens here."));
  const fileScopes = t(
    l10n(
      "settings.fileScopes",
      "Grant the bot files:read to receive files and files:write to attach files to replies. Reinstall the Slack app after changing scopes.",
    ),
  );
  if (!value) return `${t(l10n("settings.connect", "Connect a workspace"))}. ${fileScopes}`;
  if (value.editing && !value.desired)
    return `${t(
      l10n(
        "settings.editing",
        "Disconnected while you edit. Save new tokens to reconnect. Removing a token alone leaves Slack disconnected.",
      ),
    )} ${fileScopes}`;
  if (!value.desired) return status.stopped;
  if (value.health === "verified" && !value.inboundAppId) return t(l10n("settings.sendOnly", "Sending only"));
  return status[value.health];
};

const hiddenSecret = "••••••••";
// Saved tokens stay visible, masked and read-only, while Slack is connected.
const savedTokens = (t: ReturnType<typeof labels>, value: Connection) => [
  {
    type: "readOnly" as const,
    id: "botToken",
    name: t(l10n("settings.botToken", "Slack bot token")),
    value:
      value.health === "credential_unavailable" ? t(l10n("settings.tokenUnavailable", "Unavailable")) : hiddenSecret,
  },
  {
    type: "readOnly" as const,
    id: "appToken",
    name: t(l10n("settings.appToken", "App token (to receive messages)")),
    value: value.inboundAppId ? hiddenSecret : t(l10n("settings.tokenNotSet", "Not set")),
  },
];

type SettingsResult = ControlsQueryResult & {
  credentialFields?: Record<string, string>;
  actionBindings: Awaited<ReturnType<typeof sourceSettings>>["actionBindings"];
};
export const channelSettings = defineComponentView({
  id: "settings",
  title: "Slack",
  icon: "Slack",
  presentation: controlsPresentation,
  source: {
    refreshEvents: [channelsChanged, eventRef({ extensionId: "pstdio.agents", id: "changed" })],
    async query(
      ctx,
      input?: ControlsQueryParams & { supportsCredentialFields?: boolean; locale?: string },
    ): Promise<SettingsResult> {
      const { record, value } = await readConnectionStatus(ctx);
      const t = labels(input?.locale);
      const editing = Boolean(value?.editing);
      const enabled = editing || (value?.desired ?? true);
      const locked = Boolean(value?.desired || value?.runId);
      // Sources cannot change while the tokens are being edited.
      const sources = editing
        ? null
        : await sourceSettings(ctx, value, t).catch(() => ({
            groups: [
              {
                id: "sources",
                title: t(l10n("sources.title", "Sources")),
                description: t(
                  l10n("sources.unavailable", "Could not load sources. Reopen Slack settings to try again."),
                ),
                params: [],
              },
            ],
            actionBindings: [],
          }));
      const connectionActions = [];
      if (value && locked && !editing) connectionActions.push("edit-connection");
      if (value && editing && !locked) connectionActions.push("cancel-connection-edit");
      const connectionAction = connectionActions.map((id) => ({
        id,
        groupId: "connection",
        params: { revision: record.revision },
      }));
      return {
        ...(input?.supportsCredentialFields && !locked
          ? {
              credentialFields: {
                [slackTokenVariable]: t(l10n("settings.botToken", "Slack bot token")),
                [slackAppTokenVariable]: t(l10n("settings.appToken", "App token (to receive messages)")),
              },
            }
          : {}),
        actionBindings: [...connectionAction, ...(sources?.actionBindings ?? [])],
        groups: [
          {
            id: "connection",
            title: value?.teamName ?? t(l10n("sources.workspace", "Workspace")),
            description: connectionSummary(t, value, input?.supportsCredentialFields),
            collapsible: locked,
            defaultCollapsed: true,
            params: value && locked ? savedTokens(t, value) : [],
          },
          ...(value
            ? [
                {
                  id: "connect",
                  title: "",
                  params: [
                    {
                      id: "enabled",
                      type: "boolean" as const,
                      name: t(l10n("settings.enabled", "Connect")),
                      defaultValue: enabled,
                    },
                  ],
                },
              ]
            : []),
          ...(sources?.groups ?? []),
        ],
        values: { revision: record.revision, enabled },
      };
    },
    async onApply(ctx, { values, validateOnly }: ControlsApplyInput & { validateOnly?: boolean }) {
      const { record, value } = await readConnection(ctx.storage);
      if (record.revision !== values.revision) throw new Error(stale);
      const enabled = !value || values.enabled === true;
      if (!enabled && !validateOnly) return disconnect(ctx, record.revision);
      if (value) await onAssignedDevice(ctx, value);
      if (validateOnly) {
        if (value?.desired || value?.runId) throw new Error("Choose Edit connection to change the Slack tokens.");
        if (!value) await newSlackConnection(ctx, "");
        return;
      }
      await connect(ctx, record.revision);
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
