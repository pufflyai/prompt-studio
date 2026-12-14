import { readCollectionPage } from "@pstdio/sdk/data";
import { defineCommand, definePage, defineView, l10n, workbenchModes } from "@pstdio/sdk/extensions";
import { bindingParams, inboundAppParams, inboundCommands } from "./bindings";
import { channelCommands, destinationParams, resolveParams } from "./commands";
import { configurationCommands } from "./configuration";
import { connectionCommands, connectionCreateParams } from "./connection";
import { conversationProblem } from "./conversation-problems";
import { grantCommands, issueGrantParams } from "./grant-commands";
import { channelsChanged, listDeliveries, readConnection } from "./store";
import { alertParams, configureAlerts } from "./supervisor-alerts";

const matchColumns = (value: string | undefined, fields: string[]) =>
  value ? { any: fields.map((field) => ({ field, op: "textContains" as const, value })) } : undefined;

const connectionsTitle = l10n("views.connections", "Connections");
const destinationTitle = l10n("views.destinations", "Destinations");
const deliveriesTitle = l10n("views.deliveries", "Deliveries");

const connectionView = defineView({
  id: "connections",
  icon: "link",
  title: connectionsTitle,
  body: {
    kind: "dataTable",
    queryMode: "static",
    maxRows: 1,
    columns: [
      { id: "teamId", label: l10n("connections.team", "Slack workspace ID") },
      { id: "health", label: l10n("views.health", "Status") },
      { id: "desired", label: l10n("views.desired", "Enabled"), type: "boolean" },
      { id: "inboundAppId", label: l10n("connections.app", "Slack app ID") },
      { id: "deviceId", label: l10n("views.device", "Assigned device") },
    ],
    refreshEvents: [channelsChanged],
    toolbarActions: [
      {
        id: "add",
        label: l10n("connections.create", "Add Slack connection"),
        icon: "plus",
        presentation: "primary",
        command: connectionCommands.createConnection.ref,
        input: connectionCreateParams,
      },
      {
        id: "inbound",
        label: inboundCommands.configureInbound.title,
        command: inboundCommands.configureInbound.ref,
        input: inboundAppParams,
      },
    ],
    rowActions: [
      {
        id: "configure",
        label: l10n("connections.configure", "Change Slack workspace"),
        icon: "pencil",
        command: configurationCommands.editWorkspace.ref,
      },
      {
        id: "start",
        label: l10n("connections.start", "Verify and start Slack"),
        icon: "play",
        command: connectionCommands.start.ref,
      },
      {
        id: "stop",
        label: l10n("connections.stop", "Stop Slack"),
        icon: "square",
        command: connectionCommands.stopConnection.ref,
      },
      {
        id: "restart",
        label: l10n("connections.restart", "Restart Slack"),
        icon: "rotate-cw",
        command: connectionCommands.restart.ref,
      },
    ],
    async query(ctx) {
      const { value } = await readConnection(ctx.storage);
      return {
        rows: value
          ? [
              {
                id: "slack",
                values: {
                  teamId: value.teamId,
                  health: value.health,
                  desired: value.desired,
                  deviceId: value.deviceId,
                  inboundAppId: value.inboundAppId ?? null,
                },
              },
            ]
          : [],
      };
    },
  },
});

const destinations = defineView({
  id: "destinations",
  icon: "hash",
  title: destinationTitle,
  body: {
    kind: "dataTable",
    queryMode: "paged",
    initialPageSize: 50,
    pageSizeOptions: [25, 50, 100, 200],
    columns: [
      { id: "alias", label: l10n("destinations.alias", "Destination alias"), filterable: false },
      { id: "channelId", label: l10n("destinations.channel", "Slack channel ID"), filterable: false },
      { id: "teamId", label: l10n("connections.team", "Slack workspace ID"), filterable: false },
    ],
    refreshEvents: [channelsChanged],
    toolbarActions: [
      {
        id: "add",
        label: l10n("destinations.create", "Add Slack destination"),
        icon: "plus",
        presentation: "primary",
        command: channelCommands.createDestination.ref,
        input: destinationParams,
      },
    ],
    rowActions: [
      {
        id: "configure",
        label: l10n("destinations.configure", "Change Slack destination"),
        icon: "pencil",
        command: configurationCommands.editDestination.ref,
      },
    ],
    async query(ctx, { page, sorts }) {
      const fields = ["alias", "channelId", "teamId"];
      const search = matchColumns(page?.search, fields);
      const orderBy = sorts
        .filter(({ attributeId }) => fields.includes(attributeId))
        .map(({ attributeId, direction }) => ({ field: attributeId, direction }));
      const result = await readCollectionPage(ctx.storage, {
        index: "destinations",
        fields,
        orderBy: orderBy.length ? orderBy : [{ field: "alias", direction: "asc" }],
        page,
        search,
      });
      return {
        rows: result.records.map(({ fields }) => ({ id: String(fields.alias), values: fields })),
        page: result.page,
      };
    },
  },
});

const deliveries = defineView({
  id: "deliveries",
  icon: "inbox",
  title: deliveriesTitle,
  body: {
    kind: "dataTable",
    queryMode: "static",
    maxRows: 50,
    columns: [
      { id: "destination", label: l10n("destinations.alias", "Destination alias") },
      { id: "status", label: l10n("views.health", "Status") },
      { id: "error", label: l10n("views.error", "Problem") },
      { id: "receipt", label: l10n("deliveries.messageId", "Slack message timestamp") },
      { id: "id", label: l10n("deliveries.id", "Delivery ID") },
      { id: "revision", label: l10n("views.revision", "Revision"), type: "number" },
    ],
    refreshEvents: [channelsChanged],
    toolbarActions: [
      {
        id: "resolve",
        label: l10n("deliveries.resolve", "Resolve uncertain delivery"),
        command: channelCommands.resolve.ref,
        input: resolveParams,
      },
    ],
    async query(ctx) {
      const { records } = await listDeliveries(ctx.storage);
      return { rows: records.map(({ recordId, fields }) => ({ id: recordId, values: fields })) };
    },
  },
});

const grants = defineView({
  id: "grants",
  icon: "shield",
  title: l10n("views.grants", "Authorization"),
  body: {
    kind: "dataTable",
    queryMode: "paged",
    initialPageSize: 25,
    pageSizeOptions: [25, 50, 100],
    columns: [
      { id: "destination", label: l10n("destinations.alias", "Destination alias"), filterable: false },
      { id: "subject", label: l10n("grants.subject", "Authorized task"), filterable: false },
      { id: "expiresAt", label: l10n("grants.expiry", "Expires"), filterable: false, type: "date" },
      { id: "revokedAt", label: l10n("grants.revoked", "Revoked"), filterable: false, type: "date" },
      { id: "id", label: l10n("send.grant", "Authorization grant ID"), filterable: false },
    ],
    refreshEvents: [channelsChanged],
    toolbarActions: [
      {
        id: "alerts",
        label: configureAlerts.title,
        command: configureAlerts.ref,
        input: alertParams,
      },
      {
        id: "issue",
        label: grantCommands.issueGrant.title,
        command: grantCommands.issueGrant.ref,
        input: issueGrantParams,
      },
    ],
    rowActions: [{ id: "revoke", label: grantCommands.revokeGrant.title, command: grantCommands.revokeGrant.ref }],
    async query(ctx, { page }) {
      const result = await readCollectionPage(ctx.storage, {
        index: "grants",
        page,
        search: matchColumns(page?.search, ["id", "subject", "destination"]),
      });
      return {
        rows: result.records.map(({ fields }) => ({
          id: String(fields.id),
          values: {
            ...fields,
            expiresAt: typeof fields.expiresAt === "number" ? new Date(fields.expiresAt).toISOString() : null,
            revokedAt: typeof fields.revokedAt === "number" ? new Date(fields.revokedAt).toISOString() : null,
          },
        })),
        page: result.page,
      };
    },
  },
});

const bindings = defineView({
  id: "bindings",
  icon: "workflow",
  title: l10n("views.bindings", "Bindings"),
  body: {
    kind: "dataTable",
    queryMode: "paged",
    initialPageSize: 25,
    pageSizeOptions: [25, 50, 100],
    columns: [
      { id: "channelId", label: l10n("destinations.channel", "Slack channel ID"), filterable: false },
      { id: "harnessId", label: l10n("bindings.harness", "Harness ID"), filterable: false },
      { id: "model", label: l10n("bindings.model", "Model ID"), filterable: false },
      { id: "agentId", label: l10n("bindings.agent", "Approved Supervisor ID"), filterable: false },
      {
        id: "pendingActivation",
        label: l10n("bindings.pendingActivation", "Activation pending"),
        type: "boolean",
        filterable: false,
      },
      { id: "enabled", label: l10n("views.desired", "Enabled"), type: "boolean", filterable: false },
      {
        id: "generation",
        label: l10n("bindings.generation", "Current route generation"),
        type: "number",
        filterable: false,
      },
    ],
    refreshEvents: [channelsChanged],
    toolbarActions: [
      {
        id: "save",
        label: inboundCommands.configureBinding.title,
        command: inboundCommands.configureBinding.ref,
        input: bindingParams,
      },
      {
        id: "disable",
        label: inboundCommands.disableBinding.title,
        command: inboundCommands.disableBinding.ref,
        input: inboundCommands.disableBinding.params,
      },
    ],
    async query(ctx, { page }) {
      const result = await readCollectionPage(ctx.storage, {
        index: "slack-bindings",
        page,
        search: matchColumns(page?.search, ["channelId", "harnessId", "model", "agentId"]),
      });
      return {
        rows: result.records.map(({ fields }) => ({ id: String(fields.channelId), values: fields })),
        page: result.page,
      };
    },
  },
});

const conversations = defineView({
  id: "conversations",
  icon: "message-square",
  title: l10n("views.conversations", "Conversations"),
  body: {
    kind: "dataTable",
    queryMode: "paged",
    initialPageSize: 25,
    pageSizeOptions: [25, 50, 100],
    columns: [
      { id: "channelId", label: l10n("destinations.channel", "Slack channel ID"), filterable: false },
      { id: "threadTs", label: l10n("conversations.thread", "Thread timestamp"), filterable: false },
      { id: "status", label: l10n("views.health", "Status"), filterable: false },
      { id: "diagnostic", label: l10n("views.error", "Problem"), filterable: false },
      { id: "sessionId", label: l10n("grants.session", "Session ID"), filterable: false },
      { id: "priorSessionId", label: l10n("conversations.priorSession", "Prior session ID"), filterable: false },
    ],
    refreshEvents: [channelsChanged],
    async query(ctx, { page }) {
      const result = await readCollectionPage(ctx.storage, {
        index: "slack-inbox",
        page,
        search: matchColumns(page?.search, ["channelId", "threadTs", "status", "sessionId", "priorSessionId"]),
      });
      return {
        rows: result.records.map(({ fields }) => ({
          id: String(fields.id),
          values: { ...fields, diagnostic: conversationProblem(fields.diagnostic, page?.viewer?.locale) },
        })),
        page: result.page,
      };
    },
  },
});

export const channelViews = [connectionView, destinations, grants, bindings, conversations, deliveries];

// Keep task permissions, thread history and recovery available outside setup.
export const slackTools = definePage({
  id: "channels",
  title: l10n("views.tools", "Slack tools"),
  path: "channels",
  icon: "message-square",
  mode: workbenchModes.project,
  main: { kind: "panels", landing: connectionView.id, fixedTabs: true },
  slots: channelViews.map((view, order) => ({
    id: view.id,
    region: "main" as const,
    order,
    tab: { query: () => ({ label: view.title }) },
    item: { kind: "view" as const, view: view.ref, presence: "open" as const },
  })),
});

export const openSlackTools = defineCommand({
  id: "open-tools",
  title: l10n("views.openTools", "Open Slack tools"),
  palette: [{ group: "Channels", icon: "message-square" }],
  run(ctx) {
    ctx.navigation.open({ kind: "page", page: slackTools.ref });
  },
});
