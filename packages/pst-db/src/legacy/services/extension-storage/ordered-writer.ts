import { type StorageObserver, type StorageOwner, StorageRevisionChangedError } from "pst-sync";
import { coreOwnerId, observeOrderedRecord, orderedBody, projectOrderedOperation } from "pst-sync/records";
import {
  assertStorageLimits,
  fingerprint,
  type Json,
  type StorageGroup,
  type StorageTextDeclaration,
} from "pst-sync-contracts";
import type { DbClient } from "../../../db/connection.pglite";
import { compileOrderedGroup } from "../../../services/extension-storage/ordered-record-compiler";
import { createOrderedCommitJournal } from "./ordered-canonical-batch";
import { createOrderedCommitCache } from "./ordered-commit-cache";
import { publishCommittedOrderedGroup } from "./ordered-commit-projection";
import { type OrderedJournal, withOrderedOwner } from "./ordered-journal";
import { rememberOrderedTextGeneration } from "./ordered-native-recovery";
import { combineNumberEvents } from "./ordered-number-projection";
import { knownDependencies, rebaseOrderedProjection } from "./ordered-rebase";
import type { OrderedTransaction } from "./ordered-sql";
import { orderedOwnerJoinedCloud, readOrderedAuthoredState } from "./ordered-stream-state";
import type { RecordDependencies } from "./record-dependencies";
import { readProjectedRecords } from "./record-point-queries";

const savedOutcome = async (journal: OrderedJournal, operationId: string) =>
  (await journal.authoredOutcome(operationId))!;

// The authored request's identity is independent of the SQL baseline.
export const prepareCommitRequest = async (group: StorageGroup) => ({
  group,
  identity: await fingerprint(group as unknown as Json),
});

// Settled local records already are the visible baseline. Avoid publishing the same
// unchanged projection and recomputing every observation before each local save.
const prepareCommitViews = async (
  journal: OrderedJournal,
  tx: OrderedTransaction,
  owner: StorageOwner,
  ids: string[],
  cache: ReturnType<typeof createOrderedCommitCache>,
) => {
  const cached = await cache.read(tx, ids);
  if (cached) return { ...cached, recordIds: [] as string[], local: undefined };
  const row = await readOrderedAuthoredState(tx, owner);
  if (!orderedOwnerJoinedCloud(row) && (!row.pending || !(await journal.pendingFor(ids, { limit: 1 })).length))
    return {
      views: await journal.canonical(ids),
      events: [],
      recordIds: [] as string[],
      local: !row.pending && owner.extensionId !== coreOwnerId ? row : undefined,
    };
  return { ...(await rebaseOrderedProjection(journal, tx, owner, ids)), local: undefined };
};

export const readOrderedRecords = async (
  tx: Pick<DbClient, "select">,
  owner: StorageOwner,
  ids: string[],
  observer?: StorageObserver,
) => {
  const records = await readProjectedRecords(tx, owner, ids);
  for (const record of records) {
    if (!record.exists) record.revision = await observeOrderedRecord(undefined);
    observer?.read(owner, record);
  }
  return records;
};

/** The converter can author old number edits without loading the old query, log or sync services. */
export function createOrderedWriter(
  db: DbClient,
  owner: StorageOwner,
  deps: Partial<RecordDependencies> & {
    textFields?: StorageTextDeclaration[];
    withProjectWork?: <T>(id: string, task: () => Promise<T>) => Promise<T>;
  } = {},
) {
  const write = <T>(task: () => Promise<T>) => deps.withProjectWork?.(owner.workbenchId, task) ?? task();
  const commitCache = createOrderedCommitCache(db, owner);
  const commitIn = async (
    journal: OrderedJournal,
    tx: OrderedTransaction,
    { group, identity }: Awaited<ReturnType<typeof prepareCommitRequest>>,
    ownRevisions?: Map<string, string>,
  ) => {
    // Retain only this group's canonical reads. Text and core-number policy keep their SQL-visible path.
    journal = createOrderedCommitJournal(journal, owner);
    const previous = await journal.requestIdentity(group.operationId);
    if (previous) {
      if (previous !== identity) throw new Error("Operation identity reused with changed payload");
      return {
        records: [],
        projected: 0,
        events: [],
        outcome: await savedOutcome(journal, group.operationId),
        cache: undefined,
        recordIds: [] as string[],
      };
    }
    const ids = group.edits.map((edit) => edit.recordId);
    const authored = new Set(ids);
    const prepared = await prepareCommitViews(journal, tx, owner, ids, commitCache);
    const expected = new Map(
      ids.flatMap((id) => {
        const revision = deps.observer?.expected?.(owner, id);
        return revision === undefined ? [] : [[id, ownRevisions?.get(id) ?? revision] as const];
      }),
    );
    for (const record of expected.size ? await readOrderedRecords(tx, owner, [...expected.keys()]) : []) {
      if (expected.get(record.recordId) !== record.revision) throw new StorageRevisionChangedError();
    }
    const { views } = prepared;
    const operation = await compileOrderedGroup(group, views, deps.textFields);
    const projected = projectOrderedOperation(views, operation, await knownDependencies(journal, operation));
    // Admission measures content. Publication computes revisions after local settlement.
    assertStorageLimits(
      projected.map((record) => ({ recordId: record.recordId, deleted: record.deleted, ...orderedBody(record) })),
    );
    const assets = group.edits.flatMap((edit) => (edit.asset ? [edit.asset] : []));
    if (assets.length) {
      if (!deps.assets) throw new Error("Asset verification is unavailable");
      await deps.assets.verifyComplete(assets);
    }
    await rememberOrderedTextGeneration(tx, owner, operation, projected.length > 0);
    const queued = await journal.queueWithStatus(operation, identity);
    const saved = await publishCommittedOrderedGroup({
      journal,
      tx,
      owner,
      operation,
      projected,
      before: views,
      localOwner: prepared.local,
      queued,
    });
    return {
      ...saved,
      recordIds: [...new Set([...prepared.recordIds, ...saved.recordIds])],
      cache: await commitCache.stage(tx, ids, views, projected, saved),
      // Projection maintenance can include other pending groups. Only this
      // command's applied writes may advance its native load observations.
      records: saved.suppressed.has(operation.operationId)
        ? []
        : saved.records.filter((record) => authored.has(record.recordId)),
      events: combineNumberEvents([...prepared.events, ...saved.events]),
      outcome: await savedOutcome(journal, group.operationId),
    };
  };
  const notify = (
    result: Pick<
      Awaited<ReturnType<typeof commitIn>>,
      "records" | "projected" | "events" | "outcome" | "cache" | "recordIds"
    >,
  ) => {
    commitCache.committed(result.cache);
    if (result.projected) deps.statistics?.record(result.projected);
    deps.numbersChanged?.(result.events);
    if (result.recordIds.length) deps.changed?.(result.recordIds);
    if (result.records.length) deps.observer?.committed(owner, result.records, result.outcome);
    return result.outcome;
  };
  const commit = async (group: StorageGroup) => {
    const captured = structuredClone(group);
    return write(async () => {
      const request = await prepareCommitRequest(captured);
      return notify(await withOrderedOwner(db, owner, (journal, tx) => commitIn(journal, tx, request)));
    });
  };
  return { commit, commitIn, notify };
}
