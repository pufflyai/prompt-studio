import { eq, sql } from "drizzle-orm";
import type { ProjectMoveJob } from "pst-sync-contracts";
import { lockAccount, projectKey } from "./accounts";
import type { RelayTransaction } from "./database";
import { projectHomes, projectMoves, projectRetirements, syncProjects } from "./document-schema";
import { projectAdvisoryKey } from "./project-access";
import { createProjectPurge, type DeletionOwners } from "./project-deletion";
import { findProjectHome } from "./project-homes";
import { projectRetiredChannel } from "./project-notices";

const setHome = (tx: RelayTransaction, placeKey: string, key: string | null) =>
  tx
    .insert(projectHomes)
    .values({ placeKey, projectKey: key })
    .onConflictDoUpdate({ target: projectHomes.placeKey, set: { projectKey: key } });

/**
 * Gives a project's stored data to another account. Nothing is copied or rewritten, so its history, positions and
 * logs stay valid for every device. Requests at the old place get the same answer as for a retired project.
 */
export const createProjectMove = (owners: DeletionOwners) => {
  const purge = createProjectPurge(owners);
  return async (job: ProjectMoveJob, signal: AbortSignal) => {
    const from = projectKey(job.fromAccountId, job.workbenchId);
    const to = projectKey(job.toAccountId, job.workbenchId);
    const found = await owners.control.run(async (db) => {
      const [finished] = await db.select().from(projectMoves).where(eq(projectMoves.operationId, job.operationId));
      if (finished) return;
      const [source, target] = [await findProjectHome(db, from), await findProjectHome(db, to)];
      const [stale] = target
        ? await db
            .select({ key: syncProjects.projectKey })
            .from(syncProjects)
            .where(eq(syncProjects.projectKey, target))
        : [];
      const [purging] = target
        ? await db.select().from(projectRetirements).where(eq(projectRetirements.projectKey, target))
        : [];
      return { source, target, stale: Boolean(stale || purging) };
    }, signal);
    if (!found) return;
    // An unrelated older copy in the new place. The project keeps syncing in its old place until this is gone.
    if (found.source && found.target && found.target !== found.source && found.stale)
      await purge({ key: found.target, accountId: job.toAccountId, operationId: job.operationId }, signal);

    await owners.control.run(
      (db) =>
        db.transaction(async (tx) => {
          // A long download holds its project. Waiting behind it would hold up every new request, so try again later.
          await tx.execute(sql`SET LOCAL lock_timeout = '5s'`);
          await tx.execute(
            sql`SELECT pg_advisory_xact_lock(hashtextextended(${`relay-project-move:${job.workbenchId}`}, 0))`,
          );
          const [finished] = await tx.select().from(projectMoves).where(eq(projectMoves.operationId, job.operationId));
          if (finished) return;
          const key = await findProjectHome(tx, from);
          if (key) {
            await tx.execute(sql`SELECT pg_advisory_xact_lock(${projectAdvisoryKey(key)})`);
            for (const accountId of [job.fromAccountId, job.toAccountId].sort()) await lockAccount(tx, accountId);
            await setHome(tx, to, key);
            await setHome(tx, from, null);
            await tx.update(syncProjects).set({ accountId: job.toAccountId }).where(eq(syncProjects.projectKey, key));
            await tx.execute(sql`SELECT pg_notify(${projectRetiredChannel}, ${key})`);
          }
          await tx.insert(projectMoves).values({ operationId: job.operationId });
        }),
      signal,
    );
  };
};
