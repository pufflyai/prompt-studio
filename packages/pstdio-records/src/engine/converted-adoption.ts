import { isDeepStrictEqual } from "node:util";
import { applyVisible } from "../core/merge";
import { type RecordState, type Save, seqOf } from "../core/types";
import type { StoreReadView } from "../store/store";
import { BUCKETS, type PendingEntry } from "../store/types";
import { type CachedOutcomes, saveSequence } from "./admissions";
import { type Adoption, canonicalChange, planAdoption } from "./adoption";
import { type DivergentBase, reconcilePending, verifiedBase } from "./converted-pending";
import type { OrderedPolicy } from "./ordered-policy";
import { canonicalOf, type PageRecord, pendingIndex } from "./state";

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

const sameSharedBase = (local: RecordState | undefined, peer: PageRecord | undefined) => {
  if (!local || !peer) return !local && !peer;
  return (
    local.kind === peer.kind &&
    local.deleted === peer.deleted &&
    isDeepStrictEqual(local.val, peer.val) &&
    isDeepStrictEqual(local.texts ?? {}, peer.texts ?? {})
  );
};

const localContribution = (local: RecordState, peer: PageRecord | undefined, touched: boolean) => {
  if (local.deleted || touched || (peer && local.kind !== peer.kind)) return false;
  if (peer && !peer.deleted && isDeepStrictEqual(local.val, peer.val)) return;
  const change = canonicalChange(local);
  // A stale graph must not change the local value when read back from recovery.
  if (!isDeepStrictEqual(applyVisible({}, change, {}), local.val)) return false;
  return change;
};

const adoptionTarget = (store: StoreReadView, input: Adoption, device: string) => {
  const meta = store.meta();
  if (meta.legacy?.state !== "converted" || meta.joined || meta.epoch || meta.quarantined.length) return false;
  if (!validFirstEpoch(input, device)) return false;
  const buckets = new Set(input.buckets);
  for (let bucket = 0; bucket < BUCKETS; bucket++) if (!buckets.has(bucket)) return false;
  const remote = new Map(input.records.map((record) => [record.id, record]));
  if (remote.size !== input.records.length) return false;
  const declared = meta.legacy.localOnlyKinds ?? [];
  if (!Array.isArray(declared) || declared.some((kind) => typeof kind !== "string")) return false;
  const localKinds = new Set(declared);
  return { meta, remote, localKinds };
};

const compatibleCreation = (
  local: RecordState | undefined,
  row: RecordState,
  peer: PageRecord | undefined,
  touched: ReturnType<typeof pendingIndex>,
  policy?: OrderedPolicy,
) =>
  !local &&
  peer &&
  !peer.deleted &&
  peer.kind === row.kind &&
  !row.vdeleted &&
  policy?.canAdoptPendingCreation?.({ row, peer, saves: touched.get(row.id) ?? [] });

// A peer may also have records absent here. These are safe to import if no local row (including
// a pending create) occupies their address. Compare canonical values, never optimistic
// values or device-local positions. A matching rendered string alone cannot prove Yjs ancestry.
const planConvertedBase = (
  store: StoreReadView,
  input: Adoption,
  device: string,
  pending: PendingEntry[],
  policy?: OrderedPolicy,
  cached?: CachedOutcomes,
) => {
  const target = adoptionTarget(store, input, device);
  if (!target) return false;
  const { meta, remote, localKinds } = target;
  const touched = pendingIndex(pending.map((entry) => entry.save));
  const additions: PendingEntry[] = [];
  const recoverLocal: Save[] = [];
  const bases = new Map<string, DivergentBase>();
  const ids = saveSequence(store, device, meta.saveN, pending, cached);
  for (const row of store.scanAll()) {
    const local = canonicalOf(row);
    const peer = remote.get(row.id);
    if (local && localKinds.has(local.kind)) {
      const change = localContribution(local, peer, touched.has(local.id));
      if (change === false) return false;
      if (!change) continue;
      const save: Save = {
        id: ids.next(),
        device,
        base: 0,
        changes: [change],
        conditional: true,
        legacyCreate: true,
        at: Date.now(),
      };
      if (peer) recoverLocal.push(save);
      else additions.push({ save, batch: null });
      continue;
    }
    if (sameSharedBase(local, peer)) continue;
    if (compatibleCreation(local, row, peer, touched, policy)) continue;
    if (!local || !peer || local.kind !== peer.kind || !verifiedBase(local)) return false;
    if (touched.has(local.id)) bases.set(local.id, { local, peer });
  }
  return { additions, recoverLocal, saveN: ids.saveN, bases, remote, touched };
};

const isolatedCreation = (save: Save, row: RecordState | undefined, touched: ReturnType<typeof pendingIndex>) => {
  if (!row || row.vdeleted || canonicalOf(row) || touched.get(row.id)?.length !== 1) return false;
  const [change] = save.changes;
  if (save.changes.length !== 1 || save.supersedes || change.del || change.unset || change.kind !== row.kind)
    return false;
  return isDeepStrictEqual(applyVisible({}, change, {}), row.val);
};

export const planConvertedPeer = (
  store: StoreReadView,
  input: Adoption & { baseStateId?: string | null },
  device: string,
  before: PendingEntry[],
  policy?: OrderedPolicy,
  cached?: CachedOutcomes,
) => {
  const converted = planConvertedBase(store, input, device, before, policy, cached);
  if (!converted) return false;
  // The sealed parent must identify our exact publication. After another compaction
  // the relay no longer proves this ancestry, so keep the original text guard.
  const resumed = input.upToSeq > 0 && input.baseStateId && input.baseStateId === store.meta().legacy?.foundingStateId;
  const queue: PendingEntry[] = [];
  const guarded: Save[] = [];
  for (const entry of before) {
    const { save, batch } = entry;
    if (batch !== null || save.device !== device) return false;
    const newText = save.changes.some((change) =>
      Object.keys(change.text ?? {}).some((path) => !store.get(change.id)?.texts?.[path]),
    );
    if (!newText) {
      queue.push(entry);
      continue;
    }
    const { id } = save.changes[0];
    if (!resumed || converted.remote.has(id) || !isolatedCreation(save, store.get(id), converted.touched)) return false;
    // The uncompacted tail can still contain an unrelated creation at this address.
    // Refuse the whole save at ordering and retain the original draft for its author.
    guarded.push(save);
    queue.push({ save: { ...save, conditional: true, legacyCreate: true }, batch: null });
  }
  const pending = reconcilePending(queue, converted.bases);
  if (!pending) return false;
  const plan = planAdoption(store, device, input, [...converted.additions, ...pending.queue]);
  return {
    ...plan,
    batch: {
      ...plan.batch,
      outcomes: [
        ...guarded.map((save) => ({ save: save.id, status: "authored", detail: { save } })),
        ...pending.outcomes,
        ...plan.batch.outcomes,
      ],
      recoverLocal: converted.recoverLocal,
      meta: { ...plan.batch.meta, saveN: converted.saveN, legacy: null, joined: true },
    },
  };
};
