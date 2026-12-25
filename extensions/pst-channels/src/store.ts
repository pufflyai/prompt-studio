import type { ReplyFile } from "./contracts";
import { queueChanged } from "./queue";

export { queueChanged, queueVersion, waitForQueue } from "./queue";

import {
  type AssetReference,
  type ExtensionContextBase,
  type ExtensionStorageApi,
  eventRef,
  type JsonObject,
} from "@pstdio/sdk/extensions";
import { channelPage } from "./channel-model";
import { audienceRevision, type ChannelSlot, channelSlot, commitChannels } from "./channel-records";
import { type Delivery, type DeliveryJournal, recoverDelivery } from "./delivery";
import { slackLinks } from "./slack-links";

export const channelsExtensionId = "pstdio.channels";
export const channelsChanged = eventRef<{ section: string }>({ extensionId: channelsExtensionId, id: "changed" });

export type Health =
  | "stopped"
  | "queued"
  | "starting"
  | "verified"
  | "credential_unavailable"
  | "wrong_workspace"
  | "workspace_unavailable"
  | "provider_unavailable"
  | "offline";

export type Connection = {
  schema: 1;
  teamId: string;
  teamName?: string;
  inboundAppId?: string;
  deviceId: string;
  workspaceId: string;
  desired: boolean;
  generation: number;
  deliveryGeneration?: number;
  health: Health;
  runId: string | null;
  providerWorker?: string;
  installation?: string;
  legacyRevoked?: boolean;
  threads?: boolean;
  /** Disconnected so the owner can change tokens. Saving settings reconnects. */
  editing?: true;
};

export const connectionDeliveryGeneration = (connection: Connection) =>
  connection.deliveryGeneration ?? connection.generation;

export const currentDelivery = (connection: Connection, generation?: number) =>
  generation === undefined ? !connection.legacyRevoked : generation === connectionDeliveryGeneration(connection);
export type Destination = {
  schema: 1;
  alias: string;
  teamId: string;
  channelId: string;
  channelName?: string;
  audienceRevision?: string;
  fromSource?: boolean;
};

export type StoredDelivery = Delivery & { schema: 1; payloadDigest: string; filesReleased?: true };

export const schemaValue = <T>(slot: ChannelSlot) => {
  if (!slot.row) return;
  const { $asset, channelRevision, ...value } = slot.row.value;
  if (value.schema !== 1) throw new Error("This Channels record belongs to an unsupported storage version.");
  return value as T;
};

export const save = (
  storage: ExtensionStorageApi,
  slot: ChannelSlot,
  replace: JsonObject,
  asset?: AssetReference | null,
) => commitChannels(storage, [{ slot, replace, asset }]);

export const connectionKey = "slack-connection";

export const readConnection = async (storage: ExtensionStorageApi, scope = "") => {
  const key = scope.startsWith("@") ? `provider/${scope.slice(1).split("/")[0]}` : connectionKey;
  const record = await channelSlot(storage, key);
  return { record, value: schemaValue<Connection>(record) };
};

export const writeConnection = (storage: ExtensionStorageApi, observed: ChannelSlot, next: Connection) =>
  save(storage, observed, next);

export const readDestination = async (storage: ExtensionStorageApi, alias: string) => {
  const record = await channelSlot(storage, `destination/${alias}`);
  return { record, value: schemaValue<Destination>(record) };
};

export const writeDestination = (storage: ExtensionStorageApi, observed: ChannelSlot, next: Destination) =>
  save(storage, observed, { ...next, fromSource: false, audienceRevision: storage.records.ids.create() });

// Stage a new destination for the same commit as the binding. Removing the source also stops these deliveries.
export const prepareSourceAudience = async (
  storage: ExtensionStorageApi,
  teamId: string,
  channelId: string,
  channelName?: string,
) => {
  const saved = await storage.records.query({ kind: "destinations", where: { teamId, channelId }, limit: 1 });
  if (saved.rows.length) return;
  const first = await readDestination(storage, "default");
  let alias = first.value ? `slack-${channelId.toLowerCase()}` : "default";
  if (first.value && teamId.startsWith("@"))
    alias = `channel-${Bun.CryptoHasher.hash("sha256", channelId, "hex").slice(0, 20)}`;
  let previous = alias === "default" ? first : await readDestination(storage, alias);
  // A user may have reassigned the original alias. Keep its existing audience.
  if (previous.value) {
    alias = `slack-${Bun.CryptoHasher.hash("sha256", storage.records.ids.create(), "hex").slice(0, 20)}`;
    previous = await readDestination(storage, alias);
  }
  if (previous.value) throw new Error("The Slack destination changed. Check the channel and try again.");
  return {
    slot: previous.record,
    replace: {
      schema: 1,
      alias,
      teamId,
      channelId,
      fromSource: true,
      audienceRevision: storage.records.ids.create(),
      ...(channelName ? { channelName } : {}),
    } satisfies Destination,
  };
};

export async function listDestinations(storage: ExtensionStorageApi, after?: string) {
  const { rows, next } = await storage.records.query({ kind: "destinations", orderBy: "alias", limit: 50, after });
  return {
    rows: rows.map((row) => {
      const { alias, channelName, channelId, teamId } = row.value;
      return { alias, channelName, channelId, teamId, revision: audienceRevision(row) };
    }),
    next,
  };
}

export const listDeliveries = (storage: ExtensionStorageApi, cursor?: string) =>
  channelPage(storage, "deliveries", {}, 50, cursor);

export const readDelivery = async (storage: ExtensionStorageApi, id: string) => {
  const record = await channelSlot(storage, `delivery/${id}`);
  const value = schemaValue<StoredDelivery | { schema: 1; available: true }>(record);
  return { record, value: value && "status" in value ? value : undefined };
};

export const deliveryJournal = (storage: ExtensionStorageApi): DeliveryJournal => ({
  async read(id) {
    return (await readDelivery(storage, id)).value;
  },
  async save(previous, next) {
    const { record, value } = await readDelivery(storage, previous.id);
    return value?.revision === previous.revision && save(storage, record, { ...value, ...next });
  },
});

export const stageDelivery = async (
  storage: ExtensionStorageApi,
  delivery: Delivery,
  text: string,
  files?: ReplyFile[],
) => {
  if (!text.trim() || text.length > 3000) throw new Error("Enter a Slack message with at most 3,000 characters.");
  const body = files ? JSON.stringify({ text, files }) : text;
  const payloadDigest = Bun.CryptoHasher.hash("sha256", body, "hex");
  const checkReplay = (value: StoredDelivery) => {
    if (
      value.payloadDigest !== payloadDigest ||
      !!value.replyFiles !== !!(files || delivery.replyFiles) ||
      value.grantId !== delivery.grantId ||
      value.destination !== delivery.destination ||
      value.target.channelId !== delivery.target.channelId ||
      value.target.teamId !== delivery.target.teamId ||
      value.target.generation !== delivery.target.generation ||
      value.target.threadTs !== delivery.target.threadTs ||
      value.target.botUserId !== delivery.target.botUserId
    ) {
      throw new Error("This delivery key already belongs to a different message or destination.");
    }
    return value;
  };

  const current = await readDelivery(storage, delivery.id);
  if (current.value) return checkReplay(current.value);
  const payload = await stageDeliveryPayload(storage, body);
  const next: StoredDelivery = {
    ...delivery,
    schema: 1,
    payloadDigest,
    ...(files ? { replyFiles: true as const } : {}),
  };
  if (await save(storage, current.record, next, payload)) {
    queueChanged();
    return next;
  }
  const winner = (await readDelivery(storage, delivery.id)).value;
  if (winner) return checkReplay(winner);
  throw new Error("The delivery receipt could not be saved.");
};

export const stageDeliveryPayload = async (storage: ExtensionStorageApi, text: string) => {
  const payload = await storage.assets.stage({
    operationId: storage.records.ids.create(),
    source: new Blob([text], { type: "text/markdown" }),
  });
  await storage.assets.verifyComplete([payload]);
  return payload;
};

/**
 * The text Slack receives for a delivery. Its Prompt Studio links are rewritten here, once per whole
 * message; segments of a longer reply were rewritten before splitting.
 */
export const readOutgoingPost = async (storage: ExtensionStorageApi, delivery: Pick<Delivery, "id">) => {
  const { value, text, files } = await readPayload(storage, delivery);
  const outgoing = value.target.teamId.startsWith("@") || value.linksRewritten ? text : slackLinks(text);
  return files ? { text: outgoing, files } : outgoing;
};

export const readOutgoingText = async (storage: ExtensionStorageApi, delivery: Pick<Delivery, "id">) => {
  const post = await readOutgoingPost(storage, delivery);
  return typeof post === "string" ? post : post.text;
};

export const readDeliveryText = async (storage: ExtensionStorageApi, delivery: Pick<Delivery, "id">) =>
  (await readPayload(storage, delivery)).text;

async function readPayload(storage: ExtensionStorageApi, delivery: Pick<Delivery, "id">) {
  const { record, value } = await readDelivery(storage, delivery.id);
  if (!value || !record.asset) throw new Error("The delivery payload is unavailable.");
  const body = await new Response(await storage.assets.read(record.asset)).text();
  if (!value.post || !value.replyFiles || value.filesReleased) return { value, text: body, files: undefined };
  if (Bun.CryptoHasher.hash("sha256", body, "hex") !== value.payloadDigest)
    throw new Error("The post attachment changed.");
  const { text, files } = JSON.parse(body) as { text: string; files: ReplyFile[] };
  return { value, text, files };
}

export const reconcileInterruptedDeliveries = async (
  storage: ExtensionStorageApi,
  workerIsActive: (id: string, delivery: Delivery) => Promise<boolean>,
) => {
  // Collect every page before writing, since a write makes the query cursor stale.
  const ids: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await channelPage(storage, "interrupted", {}, 50, cursor)
      // Another writer made the cursor stale. The rest waits for the next pass.
      .catch((error: unknown) => {
        if (!cursor) throw error;
        return { rows: [], after: undefined };
      });
    for (const { fields } of page.rows) if (typeof fields.id === "string") ids.push(fields.id);
    cursor = page.after;
  } while (cursor);
  let changed = false;
  const journal = deliveryJournal(storage);
  for (const id of ids) {
    const delivery = await journal.read(id);
    if (!delivery || delivery.status !== "sending") continue;
    if (delivery.workerId && (await workerIsActive(delivery.workerId, delivery))) continue;
    if (await recoverDelivery(journal, delivery.id, delivery)) changed = true;
  }
  return changed;
};

export const connections = async (ctx: ExtensionContextBase) => {
  const scopes = [""];
  let cursor: string | undefined;
  do {
    const page = await ctx.storage.records.query({ kind: "providers", orderBy: "teamId", limit: 50, after: cursor });
    for (const row of page.rows) if (typeof row.value.teamId === "string") scopes.push(row.value.teamId);
    cursor = page.next ?? undefined;
  } while (cursor);
  return scopes;
};
