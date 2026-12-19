import { and, eq, isNull, or, sql } from "drizzle-orm";
import type { CutoverResult } from "pstdio-sync-contracts";
import { admitWrite } from "./accounts";
import type { connectRelay } from "./database";
import { retiredHeads, syncDocuments, syncProjects } from "./document-schema";
import { projectAdvisoryKey } from "./project-access";

/** Freeze all v1 writers together. Return only heads the authenticated member can read. */
export const createProjectCutover =
  (control: ReturnType<typeof connectRelay>) =>
  (key: string, accountId: string, userId: string, signal?: AbortSignal): Promise<CutoverResult> =>
    control.run(
      (db) =>
        db.transaction(async (tx) => {
          await tx.execute(sql`SELECT pg_advisory_xact_lock(${projectAdvisoryKey(key)})`);
          const now = new Date();
          await admitWrite(tx, key, accountId, now);
          signal?.throwIfAborted();
          await tx
            .update(syncProjects)
            .set({ format: 2, cutoverAt: now })
            .where(and(eq(syncProjects.projectKey, key), eq(syncProjects.format, 1)));
          const documents = await tx
            .select({
              documentId: syncDocuments.documentId,
              spaceOwner: syncDocuments.spaceOwner,
              lastSequence: syncDocuments.lastSequence,
            })
            .from(syncDocuments)
            .where(
              and(
                eq(syncDocuments.projectKey, key),
                eq(syncDocuments.format, 1),
                or(isNull(syncDocuments.spaceOwner), eq(syncDocuments.spaceOwner, userId)),
              ),
            )
            .unionAll(
              tx
                .select({
                  documentId: retiredHeads.documentId,
                  spaceOwner: retiredHeads.spaceOwner,
                  lastSequence: retiredHeads.lastSequence,
                })
                .from(retiredHeads)
                .where(
                  and(
                    eq(retiredHeads.projectKey, key),
                    or(isNull(retiredHeads.spaceOwner), eq(retiredHeads.spaceOwner, userId)),
                  ),
                ),
            )
            .orderBy(syncDocuments.documentId);
          signal?.throwIfAborted();
          return { documents };
        }),
      signal,
    );
