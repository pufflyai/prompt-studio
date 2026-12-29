import type { StorageOwner } from "pst-sync";
import type { StorageGroup, StorageSaveOutcome, StorageTextDeclaration } from "pst-sync-contracts";
import type { DbClient } from "../../../db/connection.pglite";
import { assertStorageOwnerAdmitted } from "../../../db/storage-admission";
import { createCommitQueue } from "../../../services/extension-storage/commit-queue";
import { withOrderedOwner } from "./ordered-journal";
import { ensureOrderedOwner } from "./ordered-owner";
import { readOrderedSaveOutcome } from "./ordered-save-outcome";
import type { OrderedTransaction } from "./ordered-sql";
import { createOrderedWriter, prepareCommitRequest, readOrderedRecords } from "./ordered-writer";
import type { RecordDependencies } from "./record-dependencies";
import { createRecordQueries, listProjectedRecords, readProjectedRevisions } from "./record-queries";
/** The public record facade owns immutable saves independently of a live connection. */
export const createOrderedResourceRecords = (
  db: DbClient,
  owner: StorageOwner,
  deps: RecordDependencies & {
    textFields?: StorageTextDeclaration[];
    withProjectWork?: <T>(id: string, task: () => Promise<T>) => Promise<T>;
  },
) => {
  const { queryIn, ...queries } = createRecordQueries(db, owner, deps.diagnostics);
  const write = <T>(task: () => Promise<T>) => deps.withProjectWork?.(owner.workbenchId, task) ?? task();
  const { commitIn, commit, notify } = createOrderedWriter(db, owner, deps);
  let initialized: Promise<void> | undefined;
  const ready = () =>
    (initialized ??= write(() => ensureOrderedOwner(db, owner)).catch((error) => {
      initialized = undefined;
      throw error;
    }));
  const afterReady = <T>(task: () => Promise<T>) =>
    write(async () => {
      await ready();
      return task();
    });
  const transaction = <T>(
    run: (
      records: {
        read: (id: string) => Promise<Awaited<ReturnType<typeof queries.readMany>>[number]>;
        readMany: (ids: string[]) => ReturnType<typeof queries.readMany>;
        readCurrentMany: (ids: string[]) => ReturnType<typeof readProjectedRevisions>;
        query: typeof queries.query;
        commit: (group: StorageGroup) => Promise<StorageSaveOutcome>;
        outcome: (id: string) => Promise<StorageSaveOutcome | undefined>;
      },
      tx: OrderedTransaction,
    ) => Promise<T>,
  ) =>
    write(async () => {
      const results: Awaited<ReturnType<typeof commitIn>>[] = [];
      const ownRevisions = new Map<string, string>();
      const queue = createCommitQueue();
      const value = await withOrderedOwner(db, owner, async (journal, tx) => {
        try {
          return await run(
            {
              read: (id) => queue.run(async () => (await readOrderedRecords(tx, owner, [id], deps.observer))[0]!),
              readMany: (ids) => queue.run(() => readOrderedRecords(tx, owner, ids, deps.observer)),
              readCurrentMany: (ids) => queue.run(() => readProjectedRevisions(tx, owner, ids)),
              query: (query) => queue.run(() => queryIn(tx, query)),
              outcome: (id) => queue.run(() => journal.authoredOutcome(id)),
              commit: (group) =>
                queue.run(async () => {
                  const result = await commitIn(
                    journal,
                    tx,
                    await prepareCommitRequest(structuredClone(group)),
                    ownRevisions,
                  );
                  for (const record of result.records) ownRevisions.set(record.recordId, record.revision);
                  results.push(result);
                  return result.outcome;
                }),
            },
            tx,
          );
        } finally {
          // Drain every admitted read and save before releasing the owner transaction.
          await queue.settled();
        }
      });
      for (const result of results) notify(result);
      return value;
    });

  return {
    ...queries,
    defineIndexes: (...input: Parameters<typeof queries.defineIndexes>) =>
      afterReady(() => queries.defineIndexes(...input)),
    query: (...input: Parameters<typeof queries.query>) => afterReady(() => queries.query(...input)),
    aggregate: (...input: Parameters<typeof queries.aggregate>) => afterReady(() => queries.aggregate(...input)),
    commit,
    read: async (id: string, _branch?: { operationId: string }) => {
      await ready();
      return (await readOrderedRecords(db, owner, [id], deps.observer))[0]!;
    },
    readMany: async (ids: string[]) => {
      if (ids.length > 100) throw new Error("A batch can read at most 100 records");
      await ready();
      return readOrderedRecords(db, owner, ids, deps.observer);
    },
    list: async (prefix = "") => {
      await ready();
      const records = await listProjectedRecords(db, owner, prefix);
      for (const record of records) deps.observer?.read(owner, record);
      return records;
    },
    outcome: (id: string) =>
      write(async () => {
        await ready();
        assertStorageOwnerAdmitted(db, owner);
        return readOrderedSaveOutcome(db, owner, id);
      }),
    transaction,
  };
};
