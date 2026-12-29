import { eq, sql } from "drizzle-orm";
import type { ProjectMoveJob } from "pst-sync-contracts";
import { lockAccount, projectKey } from "./accounts";
import type { RelayTransaction } from "./database";
import { projectHomes, projectMoves, projectRetirements, syncProjects } from "./document-schema";
import { claimProject, whenClaimed } from "./project-access";
import { createProjectPurge, type DeletionOwners } from "./project-deletion";
import { findProjectHome } from "./project-homes";
import { projectRetiredChannel } from "./project-notices";

// The project's new requests have to try again while a move waits, so the first waits are short. A project that
// stays busy gets longer ones, until its running requests can end within one.
const firstWaitMs = 1_000;
const longestWaitMs = 10_000;
// After each attempt the project stays open for longer than it was closed, so it keeps syncing until it can move.
const openRatio = 3;

const setHome = (tx: RelayTransaction, placeKey: string, key: string | null) =>
  tx
    .insert(projectHomes)
    .values({ placeKey, projectKey: key })
    .onConflictDoUpdate({ target: projectHomes.placeKey, set: { projectKey: key } });

/**
 * Gives a project's stored data to another account. Nothing is copied or rewritten, so its history, positions and
 * logs stay valid for every device. Requests at the old place get the same answer as for a retired project.
 * Returns false while the project is in use, for example by a long download. A later attempt waits longer.
 */
export const createProjectMove = (owners: DeletionOwners) => {
  const purge = createProjectPurge(owners);
  const attempts = new Map<string, { waitMs: number; after: number }>();
  return async (job: ProjectMoveJob, signal: AbortSignal): Promise<boolean> => {
    const from = projectKey(job.fromAccountId, job.workbenchId);
    const to = projectKey(job.toAccountId, job.workbenchId);
    const found = await owners.background.run(async (db) => {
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
    if (!found) return true;
    const { waitMs, after } = attempts.get(job.operationId) ?? { waitMs: firstWaitMs, after: 0 };
    if (performance.now() < after) return false;
    const inUse = () => {
      const next = Math.min(waitMs * 2, longestWaitMs);
      attempts.set(job.operationId, { waitMs: next, after: performance.now() + waitMs * openRatio });
      return false;
    };
    // An unrelated older copy in the new place. The project keeps syncing in its old place until this is gone.
    if (found.source && found.target && found.target !== found.source && found.stale)
      if (
        !(await purge({ key: found.target, accountId: job.toAccountId, operationId: job.operationId }, waitMs, signal))
      )
        return inUse();

    const swap = owners.background.run(
      (db) =>
        db.transaction(async (tx) => {
          await tx.execute(
            sql`SELECT pg_advisory_xact_lock(hashtextextended(${`relay-project-move:${job.workbenchId}`}, 0))`,
          );
          const [finished] = await tx.select().from(projectMoves).where(eq(projectMoves.operationId, job.operationId));
          if (finished) return true;
          const key = await findProjectHome(tx, from);
          if (key) {
            await claimProject(tx, key, waitMs);
            for (const accountId of [job.fromAccountId, job.toAccountId].sort()) await lockAccount(tx, accountId);
            await setHome(tx, to, key);
            await setHome(tx, from, null);
            await tx.update(syncProjects).set({ accountId: job.toAccountId }).where(eq(syncProjects.projectKey, key));
            await tx.execute(sql`SELECT pg_notify(${projectRetiredChannel}, ${key})`);
          }
          await tx.insert(projectMoves).values({ operationId: job.operationId });
          return true;
        }),
      signal,
    );
    if (!(await whenClaimed(swap))) return inUse();
    attempts.delete(job.operationId);
    return true;
  };
};
