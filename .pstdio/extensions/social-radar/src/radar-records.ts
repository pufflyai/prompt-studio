import { projectCollectionItemId } from "@pstdio/sdk/data";
import { type ExtensionContextBase, type JsonObject, type RecordView, savedViewsKind } from "@pstdio/sdk/extensions";
import { z } from "zod";
import { type Idea, type Run, snapshotSchema, type Thread } from "./schemas";

type RadarItems = { runs: Run; threads: Thread; ideas: Idea; "paused-channels": { id: string; paused?: boolean } };
type Kind = keyof RadarItems;
const byRun = { equality: ["/value/runId"] };

export const radarKinds = {
  view: savedViewsKind,
  runs: { text: ["/value/summary", "/value/failureReason"] },
  threads: {
    indexes: [byRun, { equality: ["/value/url"] }, { equality: ["/value/status"] }],
    text: ["/value/draft", "/value/outcome"],
  },
  ideas: { indexes: [byRun, { equality: ["/value/threadId"] }], text: ["/value/body"] },
  "paused-channels": {},
};
const ref = z.object({ sha256: z.string(), byteLength: z.number(), mediaType: z.string() });
const stored = z.object({ id: z.string() }).passthrough();
const key = (ctx: ExtensionContextBase, kind: Kind, id: string) => projectCollectionItemId(ctx.projectId, kind, id);
// Resuming a channel in the old app deleted its collection entry permanently.
async function currentAddress(ctx: ExtensionContextBase, kind: Kind, id: string) {
  const legacy = key(ctx, kind, id);
  if (kind !== "paused-channels") return legacy;
  const state = await ctx.storage.records.deletion(legacy);
  if (state === "pending") throw new Error("Wait for the pending resume to sync.");
  return state === "deleted" ? `pause:${id}` : legacy;
}

const observations = new WeakMap<object, RecordView>();

async function decode<K extends Kind>(ctx: ExtensionContextBase, kind: K, row: RecordView, summary = false) {
  const value = stored.parse(row.value.value);
  if (row.kind !== kind || row.id !== (await currentAddress(ctx, kind, value.id)))
    throw new Error("The radar record has a different identity.");
  if (summary) {
    delete value.snapshot;
    return value as unknown as RadarItems[K];
  }
  if (kind === "threads" && row.value.$asset) {
    const stream = await ctx.storage.assets.read(ref.parse(row.value.$asset));
    value.snapshot = snapshotSchema.parse(await new Response(stream).json());
  }
  observations.set(value, row);
  return value as unknown as RadarItems[K];
}

export async function readRadar<K extends Kind>(ctx: ExtensionContextBase, kind: K, id: string) {
  const row = await ctx.storage.records.get(await currentAddress(ctx, kind, id));
  return row && decode(ctx, kind, row);
}

export const threadSummaries = (ctx: ExtensionContextBase, where?: Record<string, string>) =>
  radarItems(ctx, "threads", where, true);

export async function radarItems<K extends Kind>(
  ctx: ExtensionContextBase,
  kind: K,
  where?: Record<string, string>,
  summary = false,
) {
  const items: RadarItems[K][] = [];
  let after: string | undefined;
  do {
    const page = await ctx.storage.records.query({ kind, where, limit: 100, after });
    for (const row of page.rows) items.push(await decode(ctx, kind, row, summary));
    after = page.next ?? undefined;
  } while (after);
  return items;
}

async function encode(ctx: ExtensionContextBase, kind: Kind, item: RadarItems[Kind], retained?: JsonObject) {
  const value: JsonObject = JSON.parse(JSON.stringify(retained ? { ...item, snapshot: undefined } : item));
  if (retained) return { value, $asset: retained };
  const stored: JsonObject = { value };
  if (kind !== "threads" || !value.snapshot) return stored;
  // A snapshot and its comment tree form one immutable capture.
  const source = new Blob([JSON.stringify(value.snapshot)], { type: "application/json" });
  const asset = await ctx.storage.assets.stage({ operationId: crypto.randomUUID(), source });
  await ctx.storage.assets.verifyComplete([asset]);
  delete value.snapshot;
  return { value, $asset: asset };
}

async function persist<K extends Kind>(
  ctx: ExtensionContextBase,
  kind: K,
  item: RadarItems[K],
  before?: RecordView,
  retained?: JsonObject,
) {
  const id = await currentAddress(ctx, kind, item.id);
  const replace = await encode(ctx, kind, item, retained);
  const result = await ctx.storage.records.commit({
    operationId: crypto.randomUUID(),
    conditional: true,
    observed: before?.at,
    localGuards: [{ id, at: before?.at ?? null }],
    edits: [{ kind, id, replace }],
  });
  return result.state !== "refused";
}

export async function addRadar<K extends Kind>(ctx: ExtensionContextBase, kind: K, item: RadarItems[K]) {
  if (!(await persist(ctx, kind, item))) throw new Error("This radar item already exists.");
}

export async function addFoundThread(ctx: ExtensionContextBase, item: Thread) {
  const id = key(ctx, "threads", item.id);
  if (await ctx.storage.records.get(id)) return false;
  return persist(ctx, "threads", item);
}

export async function reviseRadar<K extends Kind>(
  ctx: ExtensionContextBase,
  kind: K,
  before: RadarItems[K],
  next: RadarItems[K],
) {
  const row = observations.get(before);
  if (!row || row.kind !== kind || before.id !== next.id || row.id !== (await currentAddress(ctx, kind, next.id)))
    throw new Error("Read the radar item before editing.");
  const sameSnapshot = "snapshot" in before && "snapshot" in next && before.snapshot === next.snapshot;
  const retained = sameSnapshot && row.value.$asset ? ref.parse(row.value.$asset) : undefined;
  if (!(await persist(ctx, kind, next, row, retained)))
    throw new Error("The radar item changed. Reload it before editing.");
}
