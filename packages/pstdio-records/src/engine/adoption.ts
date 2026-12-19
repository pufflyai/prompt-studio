import { isDeepStrictEqual } from "node:util";
import { bucketOf } from "../core/ids";
import { checkLimits } from "../core/limits";
import { flatten } from "../core/paths";
import { type Change, type Json, type RecordState, type Save, seqOf } from "../core/types";
import { ownerOf } from "../store/registry";
import type { StoreReadView } from "../store/store";
import { BUCKETS, type Meta, type PendingEntry } from "../store/types";
import { unconfirmedOutcomes } from "./history";
import { canonicalOf, type PageRecord, pendingIndex, visible } from "./state";

export interface Adoption {
  buckets: number[];
  records: PageRecord[];
  upToSeq: number;
  upToPos: number;
  epoch: number;
  manifest: string;
  pages: Record<string, string>;
  devices: Record<string, number>;
  refound?: boolean;
  relayStateId?: string | null;
}

export const validateAdoptionRecord = (store: StoreReadView, input: Adoption, record: PageRecord) => {
  ownerOf(record.kind);
  if (!input.buckets.includes(bucketOf(record.id, BUCKETS))) throw new Error("Record outside adopted buckets");
  const previous = canonicalOf(store.get(record.id));
  if (previous && previous.kind !== record.kind) throw new Error(`Record kind cannot change: ${record.id}`);
  const canonical: RecordState = { ...record, canon: null, vdeleted: record.deleted };
  checkLimits([canonical]);
  return canonicalOf(canonical)!;
};

const rebase = (save: Save, base: number) => ({
  ...save,
  base,
  changes: save.changes.map((change) => ({
    ...change,
    ...(change.pbase ? { pbase: Object.fromEntries(Object.keys(change.pbase).map((path) => [path, base])) } : {}),
  })),
});

const canonicalChange = (record: RecordState) => {
  const change: Change = { id: record.id, kind: record.kind };
  if (record.deleted) change.del = true;
  else {
    const textPaths = new Set(Object.keys(record.texts ?? {}));
    const set: Record<string, Json> = {};
    for (const [path, value] of Object.entries(flatten(record.val))) if (!textPaths.has(path)) set[path] = value;
    change.set = set;
    if (textPaths.size) change.text = { ...record.texts };
  }
  return change;
};

const visiblePuts = (records: Map<string, RecordState>, pending: PendingEntry[], buckets?: number[]) => {
  const index = pendingIndex(pending.map((entry) => entry.save));
  const kinds = new Map([...records].map(([id, record]) => [id, record.kind]));
  for (const [id, list] of index) {
    if (records.has(id)) continue;
    if (!buckets || buckets.includes(bucketOf(id, BUCKETS)))
      kinds.set(id, list[0].changes.find((change) => change.id === id)!.kind);
  }
  return [...kinds].flatMap(([id, kind]) => {
    const record = visible(id, kind, records.get(id), index.get(id));
    return record ? [record] : [];
  });
};

/** Local canonical data and unsent drafts become one durable queue before any network work. */
export const planJoin = (store: StoreReadView, device: string, pending: PendingEntry[]) => {
  let saveN = store.meta().saveN;
  const imported: PendingEntry[] = [];
  for (const record of store.scanAll()) {
    const canon = canonicalOf(record);
    if (!canon) continue;
    imported.push({
      save: { id: `${device}:${++saveN}`, device, base: 0, changes: [canonicalChange(canon)], at: Date.now() },
      batch: null,
    });
  }
  const queue = [...imported, ...pending.map((entry) => ({ save: rebase(entry.save, 0), batch: null }))];
  const meta: Partial<Meta> = {
    appliedSeq: 0,
    appliedPos: 0,
    epoch: 0,
    counter: 0,
    saveN,
    manifest: null,
    manifestUpTo: 0,
    relayStateId: null,
    pages: {},
    devices: {},
    dirty: [],
    quarantined: [],
    joined: false,
  };
  return { puts: visiblePuts(new Map(), queue), pendingReplace: queue, meta };
};

export const planAdoption = (store: StoreReadView, device: string, input: Adoption, pending: PendingEntry[]) => {
  const mine = input.devices[device] ?? 0;
  // A converted device has not sent these saves in any epoch. Keep its atomic conflict checks.
  const converted = store.meta().legacy?.state === "converted";
  // A converted save observed the foundation, never the later writes folded into a page.
  // Even an edit followed by a revert must keep its conflict stamp against that save.
  const base = converted ? 0 : input.upToPos;
  const remaining = input.refound
    ? pending.map((entry) => ({
        save: { ...rebase(entry.save, base), conditional: converted ? entry.save.conditional : undefined },
        batch: null,
      }))
    : pending.filter((entry) => entry.batch === null || entry.batch > mine);
  const retained = new Set(remaining.map((entry) => entry.save.id));
  const records = new Map<string, RecordState>();
  for (const record of input.records) {
    records.set(record.id, validateAdoptionRecord(store, input, record));
  }
  return {
    remaining,
    batch: {
      clearBuckets: input.buckets,
      puts: visiblePuts(records, remaining, input.buckets),
      pendingReplace: remaining,
      outcomes: unconfirmedOutcomes(
        store,
        pending.filter((entry) => !retained.has(entry.save.id)),
      ),
      meta: {
        appliedSeq: input.upToSeq,
        appliedPos: input.upToPos,
        epoch: input.epoch,
        manifest: input.manifest,
        manifestUpTo: input.upToSeq,
        pages: input.pages,
        devices: input.devices,
        dirty: [],
        quarantined: input.refound ? [] : store.meta().quarantined.filter((sequence) => sequence > input.upToSeq),
        ...(input.relayStateId === undefined ? {} : { relayStateId: input.relayStateId }),
        ...(input.refound ? { counter: 0 } : {}),
      },
    },
  };
};

const validFirstEpoch = (input: Adoption, device: string) => {
  if (!input.refound || input.epoch !== 1 || Object.hasOwn(input.devices, device)) return false;
  if (input.upToSeq === 0) return input.upToPos === 0 && Object.keys(input.devices).length === 0;
  if (seqOf(input.upToPos) !== input.upToSeq || !Object.keys(input.devices).length) return false;
  return input.records.every(
    (record) =>
      record.rev <= input.upToPos &&
      Object.values(record.stamps).every(
        ([position, author]) => position <= input.upToPos && (position === 0 || author !== device),
      ),
  );
};

// A peer may also have records absent here. These are safe to import if no local row (including
// a pending create) occupies their address. Compare canonical values, never optimistic
// values or device-local positions. A matching rendered string alone cannot prove Yjs ancestry.
export const matchesConvertedBase = (store: StoreReadView, input: Adoption, device: string) => {
  const meta = store.meta();
  if (meta.legacy?.state !== "converted" || meta.joined || meta.epoch || meta.quarantined.length) return false;
  if (!validFirstEpoch(input, device)) return false;
  const buckets = new Set(input.buckets);
  for (let bucket = 0; bucket < BUCKETS; bucket++) if (!buckets.has(bucket)) return false;
  const remote = new Map(input.records.map((record) => [record.id, record]));
  if (remote.size !== input.records.length) return false;
  for (const row of store.scanAll()) {
    const local = canonicalOf(row);
    const peer = remote.get(row.id);
    // A pending create can proceed only if the peer has no canonical identity at that address.
    if (!local && !peer) continue;
    if (!local || !peer || local.kind !== peer.kind || local.deleted !== peer.deleted) return false;
    if (!isDeepStrictEqual(local.val, peer.val) || !isDeepStrictEqual(local.texts ?? {}, peer.texts ?? {}))
      return false;
  }
  return true;
};
