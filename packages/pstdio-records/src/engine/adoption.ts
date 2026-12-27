import { bucketOf } from "../core/ids";
import { checkLimits } from "../core/limits";
import { flatten } from "../core/paths";
import { matchesText } from "../core/text";
import type { Change, RecordState, Save } from "../core/types";
import { ownerOf } from "../store/registry";
import type { StoreReadView } from "../store/store";
import { BUCKETS, type Meta, type PendingEntry } from "../store/types";
import { type CachedOutcomes, saveSequence } from "./admissions";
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

export const canonicalChange = (record: RecordState) => {
  const change: Change = { id: record.id, kind: record.kind };
  if (record.deleted) change.del = true;
  else {
    // A previous schema can leave a graph behind after a plain write or deletion.
    // The canonical field decides what to send when joining another replica.
    const set = flatten(record.val);
    for (const [path, state] of Object.entries(record.texts ?? {})) {
      const value = set[path];
      if (typeof value !== "string" || !matchesText(state, value)) continue;
      change.text ??= {};
      change.text[path] = state;
      delete set[path];
    }
    change.set = set;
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
export const planJoin = (store: StoreReadView, device: string, pending: PendingEntry[], cached?: CachedOutcomes) => {
  const ids = saveSequence(store, device, store.meta().saveN, pending, cached);
  const imported: PendingEntry[] = [];
  for (const record of store.scanAll()) {
    const canon = canonicalOf(record);
    if (!canon) continue;
    imported.push({
      save: { id: ids.next(), device, base: 0, changes: [canonicalChange(canon)], at: Date.now() },
      batch: null,
    });
  }
  const queue = [...imported, ...pending.map((entry) => ({ save: rebase(entry.save, 0), batch: null }))];
  const meta: Partial<Meta> = {
    appliedSeq: 0,
    appliedPos: 0,
    epoch: 0,
    counter: 0,
    saveN: ids.saveN,
    manifest: null,
    manifestUpTo: 0,
    tailBytes: 0,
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
  // An existing device has not seen the new epoch’s post-foundation writes, even after compaction.
  // Even an edit followed by a revert must keep its conflict stamp against that save.
  const base = converted || store.meta().joined ? 0 : input.upToPos;
  const remaining = input.refound
    ? pending.map((entry) => ({
        save: {
          ...rebase(entry.save, base),
          conditional: converted || store.meta().joined || entry.save.legacyCreate ? entry.save.conditional : undefined,
        },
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
        tailBytes: 0,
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
