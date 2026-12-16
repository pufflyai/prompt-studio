import { defineCommand, l10n, params } from "@pstdio/sdk/extensions";
import {
  admitAuthorizedDelivery,
  channelError,
  grantForTask,
  ownerPrincipal,
  requireDeliverySubject,
  requireTaskAuthority,
  supportsTaskAuthority,
} from "./authorization";
import { requeueDelivery, resolveDelivery } from "./delivery";
import { slackChannelId } from "./gateway-protocol";
import {
  channelsChanged,
  connectionDeliveryGeneration,
  deliveryJournal,
  listDeliveries,
  listDestinations,
  readConnection,
  readDestination,
  writeDestination,
} from "./store";
import { reply } from "./task-reply";

const validAlias = /^[a-z0-9][a-z0-9-]{0,62}$/;
const deliveryId = params.text({ label: l10n("deliveries.id", "Delivery ID"), required: true });
const destinationAlias = params.text({
  label: l10n("destinations.alias", "Destination alias"),
  description: l10n("destinations.aliasHelp", "Use lowercase letters, numbers, and hyphens."),
  required: true,
});
export const destinationParams = {
  alias: destinationAlias,
  channelId: params.text({
    label: l10n("destinations.channel", "Slack channel ID"),
    description: l10n(
      "destinations.channelHelp",
      "Choose the exact Slack channel or DM. Check its audience before saving.",
    ),
    required: true,
  }),
};

const createDestination = defineCommand({
  id: "destinations-create",
  palette: [{ group: "Slack" }],
  title: l10n("destinations.create", "Add Slack destination"),
  cli: { path: ["destinations", "create"] },
  params: destinationParams,
  async run(ctx, { alias, channelId }) {
    if (!validAlias.test(alias)) throw new Error("Use a lowercase alias of up to 63 letters, numbers, and hyphens.");
    if (!slackChannelId.test(channelId)) throw new Error("Enter the Slack channel ID beginning with C, D, or G.");
    const { value: connection } = await readConnection(ctx.storage);
    if (!connection) throw new Error("Add a Slack connection before adding a destination.");
    const { record, value } = await readDestination(ctx.storage, alias);
    if (value) throw new Error("This destination alias already exists.");
    const next = { schema: 1 as const, alias, channelId, teamId: connection.teamId };
    if (!(await writeDestination(ctx.storage, record, next))) throw new Error("This destination alias already exists.");
    const saved = await readDestination(ctx.storage, alias);
    await ctx.events.emit(channelsChanged, { section: "destinations" });
    return { ...saved.value, revision: saved.record.revision };
  },
});

const configureDestination = defineCommand({
  id: "destinations-configure",
  title: l10n("destinations.configure", "Change Slack destination"),
  cli: { path: ["destinations", "configure"] },
  params: {
    ...destinationParams,
    revision: params.text({ label: l10n("destinations.revision", "Expected destination revision"), required: true }),
  },
  async run(ctx, { alias, channelId, revision }) {
    if (alias === "default") ownerPrincipal(requireTaskAuthority(ctx));
    if (!validAlias.test(alias) || !slackChannelId.test(channelId))
      throw new Error("Enter a valid alias and channel ID.");
    const { value: connection } = await readConnection(ctx.storage);
    if (!connection) throw new Error("Add a Slack connection before editing a destination.");
    const { record, value } = await readDestination(ctx.storage, alias);
    if (!value || record.revision !== revision) throw new Error("The destination changed. Reload it before editing.");
    const { channelName: _name, ...previous } = value;
    const next = { ...previous, channelId, teamId: connection.teamId };
    if (!(await writeDestination(ctx.storage, record, next))) {
      throw new Error("The destination changed. Reload it before editing.");
    }
    const saved = await readDestination(ctx.storage, alias);
    await ctx.events.emit(channelsChanged, { section: "destinations" });
    return { ...saved.value, revision: saved.record.revision };
  },
});

// Use a short snapshot in the confirmation dialog. Raw storage revisions can exceed dialog limits.
const destinationSnapshot = (revision: string) => Bun.CryptoHasher.hash("sha256", revision, "hex");

const destinationAudience = defineCommand({
  id: "destination-audience",
  title: l10n("destinations.current", "Current Slack destination"),
  params: { alias: params.text() },
  async run(ctx, { alias }) {
    if (!alias || !validAlias.test(alias)) return [];
    const { value, record } = await readDestination(ctx.storage, alias);
    return value
      ? [{ id: destinationSnapshot(record.revision), label: [value.teamId, value.channelId].join(" / ") }]
      : [];
  },
});

const editDestination = defineCommand({
  id: "edit-destination",
  palette: [{ group: "Slack" }],
  requiresOwnerConfirmation: true,
  title: l10n("destinations.configure", "Change Slack destination"),
  params: {
    alias: destinationAlias,
    audience: params.select({
      required: true,
      label: destinationAudience.title,
      options: {
        command: destinationAudience.ref,
        valueField: "id",
        labelField: "label",
        params: { alias: params.valueOf("alias") },
      },
    }),
    channelId: destinationParams.channelId,
  },
  async run(ctx, { alias, audience, channelId }) {
    if (!validAlias.test(alias)) throw new Error("Enter a valid alias.");
    const { value, record } = await readDestination(ctx.storage, alias);
    if (!value || destinationSnapshot(record.revision) !== audience)
      throw new Error("The destination changed. Reload it before editing.");
    return configureDestination.run(ctx, { alias, channelId, revision: record.revision });
  },
});

const destinations = defineCommand({
  id: "destinations-list",
  title: l10n("destinations.list", "List Slack destinations"),
  cli: { path: ["destinations", "list"] },
  params: { cursor: params.text({ label: l10n("destinations.cursor", "Page cursor") }) },
  async run(ctx, { cursor }) {
    const { records, cursor: nextCursor } = await listDestinations(ctx.storage, cursor);
    return { items: records.map(({ fields, revision }) => ({ ...fields, revision })), nextCursor };
  },
});

const sendKey = params.text({ label: l10n("send.key", "Delivery key"), required: true });
const authorizationGrant = params.text({ label: l10n("send.grant", "Authorization grant ID"), required: true });

const resolveChannel = async (storage: Parameters<typeof readDestination>[0], channel: string) => {
  const name = channel.replace(/^#/, "");
  const { value: connection } = await readConnection(storage);
  if (connection && name) {
    const matches = await storage.records.query({
      index: "destinations",
      where: {
        all: [
          { field: "teamId", op: "eq", value: connection.teamId },
          { field: "channelName", op: "eq", value: name },
        ],
      },
      fields: ["alias"],
      limit: 2,
    });
    if (matches.records.length > 1)
      throw channelError("invalid_delivery", "Several saved destinations use this channel name. Choose --destination.");
    const alias = matches.records[0]?.fields.alias;
    if (typeof alias === "string") {
      if (
        !channel.startsWith("#") &&
        name !== alias &&
        validAlias.test(name) &&
        (await readDestination(storage, name)).value
      )
        throw channelError("invalid_delivery", "Use # for the Slack channel name or --destination for the alias.");
      return alias;
    }
  }
  if (channel.startsWith("#") || !validAlias.test(name))
    throw channelError("invalid_delivery", "Choose a saved channel.");
  return name;
};
const send = defineCommand({
  id: "send",
  title: l10n("send.title", "Send a Slack message"),
  description: l10n("send.authorized", "Queue a final message using the grant issued for this task and destination."),
  cli: true,
  params: {
    destination: params.text({ label: destinationAlias.label }),
    channel: params.text({ label: l10n("send.channel", "Channel") }),
    key: params.text({ label: sendKey.label }),
    message: params.markdown({ label: l10n("send.message", "Message") }),
    messageFile: params.text({ label: l10n("send.messageFile", "Project Markdown file ID") }),
    authorizationGrant: params.text({ label: authorizationGrant.label }),
  },
  async run(ctx, { destination: alias, channel, key: providedKey, message, messageFile, authorizationGrant }) {
    const authority = requireTaskAuthority(ctx);
    if ((await ctx.account.projectSyncStatus()).state !== "local") {
      throw channelError("access_denied", "This Slack grant belongs to a local project.");
    }
    if (Boolean(message) === Boolean(messageFile)) {
      throw channelError("invalid_delivery", "Provide a message or one project Markdown file.");
    }
    if (alias && channel) throw channelError("invalid_delivery", "Choose a channel or destination, not both.");
    const destination = channel ? await resolveChannel(ctx.storage, channel) : (alias ?? "default");
    const grantId = authorizationGrant ?? (await grantForTask(ctx.storage, authority, destination));
    const key =
      providedKey ?? Bun.CryptoHasher.hash("sha256", JSON.stringify([destination, message, messageFile]), "hex");
    const text = messageFile ? () => ctx.files.readText(messageFile) : (message ?? "");
    const delivery = await admitAuthorizedDelivery(ctx.storage, authority, { destination, grantId, key, text });
    await ctx.events.emit(channelsChanged, { section: "deliveries" });
    return publicDelivery(delivery);
  },
});

const testDestination = defineCommand({
  id: "test",
  title: l10n("send.test", "Test a Slack destination"),
  cli: true,
  params: { destination: destinationAlias, key: sendKey, authorizationGrant },
  run: (ctx, input) => send.run(ctx, { ...input, message: "Prompt Studio Slack connection test." }),
});

const ownerSend = defineCommand({
  id: "send-owner",
  title: l10n("send.ownerTitle", "Send Slack message as project owner"),
  requiresOwnerConfirmation: true,
  params: send.params,
  run: send.run,
});

const ownerTestDestination = defineCommand({
  id: "test-owner",
  title: testDestination.title,
  requiresOwnerConfirmation: true,
  params: testDestination.params,
  run: testDestination.run,
});

const deliveries = defineCommand({
  id: "deliveries-list",
  title: l10n("deliveries.list", "List Slack deliveries"),
  cli: { path: ["deliveries", "list"] },
  params: { cursor: params.text({ label: l10n("deliveries.cursor", "Page cursor") }) },
  async run(ctx, { cursor }) {
    const { records, cursor: nextCursor } = await listDeliveries(ctx.storage, cursor);
    return { items: records.map(({ fields }) => fields), nextCursor };
  },
});

const showDelivery = defineCommand({
  id: "deliveries-show",
  title: l10n("deliveries.show", "Show Slack delivery"),
  cli: { path: ["deliveries", "show"] },
  params: { id: deliveryId },
  async run(ctx, { id }) {
    const delivery = await deliveryJournal(ctx.storage).read(id);
    return delivery ? publicDelivery(delivery) : null;
  },
});

export const resolveParams = {
  id: deliveryId,
  revision: params.number({ label: l10n("deliveries.revision", "Expected delivery revision"), required: true }),
  decision: params.select({
    label: l10n("deliveries.decision", "Resolution"),
    options: [
      {
        value: "confirm",
        label: "Confirm the message in Slack",
        localizedLabel: l10n("deliveries.confirm", "Confirm the message in Slack"),
      },
      {
        value: "abandon",
        label: "Abandon this delivery",
        localizedLabel: l10n("deliveries.abandon", "Abandon this delivery"),
      },
    ],
    required: true,
  }),
  messageId: params.text({ label: l10n("deliveries.messageId", "Slack message timestamp") }),
};

const resolve = defineCommand({
  id: "deliveries-resolve",
  palette: [{ group: "Slack" }],
  requiresOwnerConfirmation: true,
  title: l10n("deliveries.resolve", "Resolve uncertain delivery"),
  cli: { path: ["deliveries", "resolve"] },
  params: resolveParams,
  async run(ctx, { id, revision, decision, messageId }) {
    if (decision !== "confirm" && decision !== "abandon") {
      throw new Error("Choose whether to confirm the Slack message or abandon the delivery.");
    }
    const resolution =
      decision === "confirm" ? { kind: "confirm" as const, messageId: messageId ?? "" } : { kind: "abandon" as const };
    if (supportsTaskAuthority(ctx)) ownerPrincipal(requireTaskAuthority(ctx));
    const delivery = await resolveDelivery(deliveryJournal(ctx.storage), id, revision, resolution);
    await ctx.events.emit(channelsChanged, { section: "deliveries" });
    return publicDelivery(delivery);
  },
});

const retryDelivery = defineCommand({
  id: "deliveries-retry",
  title: l10n("deliveries.retry", "Retry Slack delivery"),
  cli: { path: ["deliveries", "retry"] },
  params: { id: deliveryId },
  async run(ctx, { id }) {
    const authority = requireTaskAuthority(ctx);
    if ((await ctx.account.projectSyncStatus()).state !== "local") {
      throw channelError("access_denied", "This Slack grant belongs to a local project.");
    }
    const journal = deliveryJournal(ctx.storage);
    const delivery = await journal.read(id);
    await requireDeliverySubject(ctx.storage, delivery, authority);
    if (!delivery) throw channelError("access_denied", "This delivery is not available for this task.");
    const { value: connection } = await readConnection(ctx.storage);
    if (
      !connection?.desired ||
      connectionDeliveryGeneration(connection) !== delivery.target.generation ||
      connection.deviceId !== authority.deviceId
    ) {
      throw channelError("connection_disabled", "The original connection generation is no longer active.");
    }
    const next = await requeueDelivery(journal, delivery);
    await ctx.events.emit(channelsChanged, { section: "deliveries" });
    return publicDelivery(next);
  },
});

const ownerRetryDelivery = defineCommand({
  id: "deliveries-retry-owner",
  title: retryDelivery.title,
  requiresOwnerConfirmation: true,
  params: retryDelivery.params,
  run: retryDelivery.run,
});

const publicDelivery = <T extends import("./delivery").Delivery>(item: T) => ({
  id: item.id,
  revision: item.revision,
  destination: item.destination,
  target: item.target,
  status: item.status,
  attempts: item.attempts,
  ...(item.streamAction ? { streamAction: item.streamAction } : {}),
  receipt: item.receipt,
  error: item.error,
  retryAt: item.retryAt,
  createdAt: item.createdAt,
});

export const channelCommands = {
  createDestination,
  configureDestination,
  destinationAudience,
  editDestination,
  destinations,
  send,
  reply,
  ownerSend,
  testDestination,
  ownerTestDestination,
  deliveries,
  showDelivery,
  resolve,
  retryDelivery,
  ownerRetryDelivery,
};
