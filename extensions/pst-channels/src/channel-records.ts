import { projectRecordId } from "@pstdio/sdk/data";
import type { AssetReference, ExtensionStorageApi, JsonObject, RecordEdit, RecordView } from "@pstdio/sdk/extensions";

const prefixes = {
  connection: "slack-connection",
  providers: "provider/",
  destinations: "destination/",
  deliveries: "delivery/",
  bindings: "binding/",
  inbox: "ingress/",
  received: "received/",
  clock: "slack-inbox-clock",
  cleanup: "slack-file-cleanup",
  deferred: "slack-deferred-roots",
  mentions: "slack-mention/",
  threads: "slack-thread/",
  roots: "slack-thread-root/",
  answers: "reply-answer/",
  messages: "reply-plan-message/",
  openings: "reply-plan-opening/",
  skipped: "reply-plan-skipped/",
  streams: "reply-stream/",
  plans: "reply-stream-plan/",
};

const mapped = Object.fromEntries(Object.entries(prefixes).map(([kind, prefix]) => [kind, { upgrade: { prefix } }]));

export const channelKinds = {
  ...mapped,
  providers: { ...mapped.providers, indexes: [{ orderBy: ["teamId"] }] },
  destinations: {
    ...mapped.destinations,
    indexes: [{ orderBy: ["alias"] }, { equality: ["teamId", "channelId"] }, { equality: ["teamId", "channelName"] }],
  },
};

// An audience revision is durable across restarts. A Records observation only
// authorizes a local write and can change when an unrelated message arrives.
export function audienceRevision(row: RecordView) {
  if (typeof row.value.channelRevision === "string") return row.value.channelRevision;
  return Bun.CryptoHasher.hash("sha256", JSON.stringify([row.id, row.value]), "hex");
}

export async function channelSlot({ records }: ExtensionStorageApi, key: string) {
  const kind = Object.entries(prefixes).find(([, prefix]) => key.startsWith(prefix))?.[0];
  if (!kind) throw new Error("Unrecognized Channels key.");
  const id = projectRecordId(records.projectId, key);
  const row = await records.get(id);
  if (row && row.kind !== kind) throw new Error("Unexpected Channels record kind.");
  return {
    id,
    kind,
    row,
    revision: row ? audienceRevision(row) : "absent",
    asset: (row?.value.$asset ?? null) as AssetReference | null,
  };
}

export type ChannelSlot = Awaited<ReturnType<typeof channelSlot>>;
export type ChannelWrite = { slot: ChannelSlot } & (
  | { replace: JsonObject; asset?: AssetReference | null }
  | { set: JsonObject }
  | { remove: true }
);

function edit({ slot, ...write }: ChannelWrite): RecordEdit {
  const { id, kind } = slot;
  if ("remove" in write) return { id, kind, delete: true };
  if ("set" in write) return { id, kind, set: write.set };
  const asset = write.asset === undefined ? slot.asset : write.asset;
  const routing = ["bindings", "connection", "providers", "destinations"].includes(kind);
  const replace = {
    ...write.replace,
    ...(asset ? { $asset: asset } : {}),
    ...(routing ? { channelRevision: crypto.randomUUID() } : {}),
  };
  return { id, kind, replace };
}

export async function commitChannels(
  { records }: ExtensionStorageApi,
  writes: ChannelWrite[],
  dependencies: ChannelSlot[] = [],
) {
  const guards = [...writes.map((write) => write.slot), ...dependencies];
  const outcome = await records.commit({
    operationId: crypto.randomUUID(),
    conditional: true,
    localGuards: guards.map(({ id, row }) => ({ id, at: row?.at ?? null })),
    edits: writes.map(edit),
  });
  return outcome.state !== "refused";
}
