import { defineNavigationItem, definePage, defineView, l10n, workbenchModes } from "@pstdio/sdk/extensions";
import { channelCommands, destinationParams, resolveParams } from "./commands";
import { connectionCommands, connectionCreateParams } from "./connection";
import { channelsChanged, listDeliveries, listDestinations, readConnection } from "./store";

const connectionsTitle = l10n("views.connections", "Connections");
const destinationTitle = l10n("views.destinations", "Destinations");
const deliveriesTitle = l10n("views.deliveries", "Deliveries");

const connectionView = defineView({
  id: "connections",
  title: connectionsTitle,
  body: {
    kind: "dataTable",
    queryMode: "static",
    maxRows: 1,
    columns: [
      { id: "teamId", label: l10n("connections.team", "Slack workspace ID") },
      { id: "health", label: l10n("views.health", "Status") },
      { id: "desired", label: l10n("views.desired", "Enabled"), type: "boolean" },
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
    ],
    rowActions: [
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
  title: destinationTitle,
  body: {
    kind: "dataTable",
    queryMode: "static",
    maxRows: 50,
    columns: [
      { id: "alias", label: l10n("destinations.alias", "Destination alias") },
      { id: "channelId", label: l10n("destinations.channel", "Slack channel ID") },
      { id: "teamId", label: l10n("connections.team", "Slack workspace ID") },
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
    async query(ctx) {
      const { records } = await listDestinations(ctx.storage);
      return { rows: records.map(({ recordId, fields }) => ({ id: recordId, values: fields })) };
    },
  },
});

const deliveries = defineView({
  id: "deliveries",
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

const connectionsPage = definePage({
  id: "connections",
  title: l10n("views.title", "Channels"),
  path: "channels",
  icon: "message-square",
  mode: workbenchModes.project,
  main: { kind: "view", view: connectionView.ref, cardinality: "one", presentation: "page" },
  slots: [],
});

const destinationsPage = definePage({
  id: "destinations",
  title: destinationTitle,
  path: "channel-destinations",
  parent: connectionsPage.ref,
  mode: workbenchModes.project,
  main: { kind: "view", view: destinations.ref, cardinality: "one", presentation: "page" },
  slots: [],
});

const deliveriesPage = definePage({
  id: "deliveries",
  title: deliveriesTitle,
  path: "channel-deliveries",
  parent: connectionsPage.ref,
  mode: workbenchModes.project,
  main: { kind: "view", view: deliveries.ref, cardinality: "one", presentation: "page" },
  slots: [],
});

const navigation = defineNavigationItem({
  id: "channels",
  label: l10n("views.title", "Channels"),
  icon: "message-square",
  owner: workbenchModes.project,
  action: { kind: "page", page: connectionsPage.ref },
});
const destinationsNavigation = defineNavigationItem({
  id: "destinations",
  label: destinationTitle,
  owner: connectionsPage.ref,
  action: { kind: "page", page: destinationsPage.ref },
});
const deliveriesNavigation = defineNavigationItem({
  id: "deliveries",
  label: deliveriesTitle,
  owner: connectionsPage.ref,
  action: { kind: "page", page: deliveriesPage.ref },
});

export const channelViews = [connectionView, destinations, deliveries];
export const channelPages = [connectionsPage, destinationsPage, deliveriesPage];
export const channelNavigation = [navigation, destinationsNavigation, deliveriesNavigation];
