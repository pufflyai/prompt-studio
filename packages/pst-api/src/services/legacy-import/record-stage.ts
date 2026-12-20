import { isDeepStrictEqual } from "node:util";
import { canonicalExtensionId, extensionTransportName } from "pstdio-api-contracts/extension-host";
import type { LegacyRecordSource, stageSqliteCore } from "pstdio-db";
import { pendingIndex, type Save, type Store } from "pstdio-records";
import type { SyncSpace } from "pstdio-sync/encryption";
import { serviceAddress } from "pstdio-sync/relay";
import { requestHash } from "../records/identity";
import { createLegacyBridge } from "../relay/legacy-bridge";
import { importRecord, pendingOperation, type RecordOwner } from "./record-values";

type Project = Parameters<typeof createLegacyBridge>[0] & { space: SyncSpace };
type Target = Parameters<NonNullable<Parameters<typeof stageSqliteCore>[2]>>[0];
export type RecordInput = { home: string; deviceId: string; projects: Project[] };
export type RecordProgress = (page: { projectId: string; copied: number }) => void;

const cursors = async (input: RecordInput, projectId: string, owners: RecordOwner[]) => {
  if (!owners.some((owner) => owner.joined)) return;
  const matches = input.projects.filter((p) => p.workbenchId === projectId);
  const project = matches[0];
  if (matches.length !== 1 || !project || project.space.projectId !== projectId || project.space.spaceOwner !== null)
    throw new Error("Missing verified legacy project space");
  const bridge = createLegacyBridge(project, input.home);
  const streams = [];
  for (const owner of owners) {
    if (!owner.joined) continue;
    const documentId = await project.space.documentId(extensionTransportName(owner.extensionId, "record-stream-v2"));
    const receipt = await bridge.head(null, documentId);
    // A receipt corroborates the cloned database. It cannot advance a stale backup.
    if (receipt !== undefined && receipt !== owner.after) throw new Error("Legacy receipt and owner cursor disagree");
    streams.push({ documentId, after: owner.after, skipped: owner.skipped, ...(receipt !== undefined && { receipt }) });
  }
  return { projectId, origin: serviceAddress(project.relayOrigin), spaceOwner: null, owners: streams };
};

export const recordPlan = async (target: Target, source: LegacyRecordSource, input: RecordInput, projectId: string) => {
  if (!input.deviceId) throw new Error("Missing import device ID");
  const installed = new Set(
    target.sqlite
      .query<{ extension_id: string }, []>("SELECT extension_id FROM extensions")
      .all()
      .map((row) => canonicalExtensionId(row.extension_id)),
  );
  const owners = source.owners
    .filter((o) => o.projectId === projectId)
    .map((o) => ({ ...o, installed: installed.has(canonicalExtensionId(o.extensionId)) }));
  for (const owner of owners) {
    if (["pstdio", "core", "pstdio.personal-history", "pstdio.automation-runs"].includes(owner.extensionId))
      throw new Error("Legacy owner requires dedicated core conversion");
  }
  const relay = await cursors(input, projectId, owners);
  const signature = requestHash([1, input.deviceId, owners, relay ?? null]);
  return { source, projectId, device: input.deviceId, owners, relay, signature };
};
export type RecordPlan = Awaited<ReturnType<typeof recordPlan>>;

const operations = async (plan: RecordPlan, owners: Map<number, RecordOwner>) => {
  const saves: Save[] = [];
  const ids = new Set<string>();
  for await (const { ownerId, operation } of plan.source.operations(plan.projectId)) {
    if (ids.has(operation.operationId)) throw new Error("Duplicate operation ID across legacy owners");
    ids.add(operation.operationId);
    saves.push(pendingOperation(owners.get(ownerId)!, operation, plan.device));
  }
  if (saves.length !== plan.owners.reduce((n, owner) => n + owner.pending, 0))
    throw new Error("Legacy operation count mismatch");
  return saves;
};

const stagePending = (store: Store, saves: Save[]) => {
  const stored = store.pending();
  if (stored.length > saves.length) throw new Error("Unexpected staged saves");
  for (const [index, entry] of stored.entries())
    if (entry.batch !== null || !isDeepStrictEqual(entry.save, saves[index]))
      throw new Error("Staged pending verification failed");
  for (let offset = stored.length; offset < saves.length; offset += 32) {
    const pendingAdd = saves.slice(offset, offset + 32);
    store.commit({ pendingAdd, meta: { legacy: { ...store.meta().legacy, pending: offset + pendingAdd.length } } });
  }
  if (
    stored.length !== saves.length &&
    !isDeepStrictEqual(
      store.pending(),
      saves.map((save) => ({ save, batch: null })),
    )
  )
    throw new Error("Staged pending verification failed");
};

const verifyRelayCursor = (store: Store, plan: RecordPlan) => {
  const legacy = store.meta().legacy;
  if (!legacy) throw new Error("Missing staged record identity");
  if (legacy.rows === undefined) {
    store.commit({ meta: { legacy: { ...legacy, ...plan.relay, rows: 0 } } });
    return 0;
  }
  const { projectId, origin, spaceOwner, owners } = legacy;
  const actual = owners === undefined ? undefined : { projectId, origin, spaceOwner, owners };
  if (!isDeepStrictEqual(actual, plan.relay)) throw new Error("Staged relay cursor verification failed");
  return Number(legacy.rows);
};

export const stageRecords = async (store: Store, plan: RecordPlan, progress?: RecordProgress) => {
  const { projectId, relay } = plan;
  const owners = new Map(plan.owners.map((owner) => [owner.id, owner]));
  const saves = await operations(plan, owners);
  const queue = pendingIndex(saves);
  const prefix = verifyRelayCursor(store, plan);
  let live = 0;
  let tombstones = 0;
  const identities = new Set<string>();
  for await (const page of plan.source.pages(projectId)) {
    const copying = live + tombstones >= prefix;
    const puts = page.map((row) => {
      const record = importRecord(owners.get(row.ownerId)!, row, queue, !!relay);
      if (identities.has(record.id) || (copying && store.get(record.id)))
        throw new Error("Colliding legacy record address");
      identities.add(record.id);
      if (record.vdeleted) tombstones++;
      else live++;
      return record;
    });
    const copied = live + tombstones;
    if (!copying && copied > prefix) throw new Error("Incomplete staged records page");
    if (copying) store.commit({ puts, meta: { legacy: { ...store.meta().legacy, ...relay, rows: copied } } });
    for (const { optimisticTexts: _, ...record } of puts) {
      const read = store.get(record.id);
      if (!isDeepStrictEqual(record, read) || JSON.stringify(record.val) !== JSON.stringify(read?.val))
        throw new Error("Staged record verification failed");
    }
    if (copying) progress?.({ projectId, copied });
  }
  if (
    queue.size ||
    live + tombstones < prefix ||
    live !== plan.owners.reduce((n, o) => n + o.live, 0) ||
    tombstones !== plan.owners.reduce((n, o) => n + o.tombstones, 0)
  )
    throw new Error("Staged record count mismatch");
  stagePending(store, relay ? saves : []);
  return { live, tombstones, pending: relay ? saves.length : 0 };
};
