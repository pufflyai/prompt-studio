import { and, eq, exists, gt, inArray, lte } from "drizzle-orm";
import { lockAccount, removeRows } from "./accounts";
import type { connectRelay } from "./database";
import { retiredHeads, syncDocuments, syncProjects, syncStates, syncUpdates } from "./document-schema";
import { tryLockProject } from "./project-access";

const retentionMs = 30 * 24 * 60 * 60 * 1000;
const pageSize = 100;

/** Keep the project format after the bridge expires. Deleting the project would reopen v1 writes. */
export const retireLegacyDocuments = async (
  connection: ReturnType<typeof connectRelay>,
  now: Date,
  signal?: AbortSignal,
) => {
  const cutoff = new Date(now.getTime() - retentionMs);
  const expired = and(eq(syncProjects.format, 2), lte(syncProjects.cutoverAt, cutoff));
  let after = "";
  while (true) {
    const projects = await connection.run(
      (db) =>
        db
          .select({ key: syncProjects.projectKey, account: syncProjects.accountId })
          .from(syncProjects)
          .where(
            and(
              expired,
              gt(syncProjects.projectKey, after),
              exists(
                db
                  .select({ id: syncDocuments.documentId })
                  .from(syncDocuments)
                  .where(and(eq(syncDocuments.projectKey, syncProjects.projectKey), eq(syncDocuments.format, 1))),
              ),
            ),
          )
          .orderBy(syncProjects.projectKey)
          .limit(pageSize),
      signal,
    );
    for (const { key, account } of projects) {
      after = key;
      // Leave busy projects for a later sweep and release ownership between pages.
      while (
        await connection.run(
          (db) =>
            db.transaction(async (tx) => {
              if (!(await tryLockProject(tx, key))) return false;
              await lockAccount(tx, account);
              const page = await tx
                .select({
                  documentId: syncDocuments.documentId,
                  spaceOwner: syncDocuments.spaceOwner,
                  lastSequence: syncDocuments.lastSequence,
                })
                .from(syncDocuments)
                .innerJoin(syncProjects, eq(syncProjects.projectKey, syncDocuments.projectKey))
                .where(and(expired, eq(syncDocuments.projectKey, key), eq(syncDocuments.format, 1)))
                .orderBy(syncDocuments.documentId)
                .limit(pageSize);
              if (!page.length) return false;
              await tx.insert(retiredHeads).values(page.map((row) => ({ ...row, projectKey: key })));
              const ids = page.map((row) => row.documentId);
              const matches = (table: typeof syncUpdates | typeof syncStates | typeof syncDocuments) =>
                and(eq(table.projectKey, key), inArray(table.documentId, ids));
              await tx.execute(removeRows("relay_sync_updates", matches(syncUpdates), now));
              await tx.execute(removeRows("relay_sync_states", matches(syncStates), now));
              await tx.delete(syncDocuments).where(matches(syncDocuments));
              return page.length === pageSize;
            }),
          signal,
        )
      )
        signal?.throwIfAborted();
    }
    if (projects.length < pageSize) return;
  }
};
