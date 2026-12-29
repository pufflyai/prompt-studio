import { asc, eq, ne } from "drizzle-orm";
import { canonicalJson, identitySchema } from "pst-sync-contracts";
import { z } from "zod";
import type { ManagerTransaction } from "./database";
import { projectMoves, spaceKeys, type teams, workbenches } from "./schema";
import { teamNameSchema } from "./teams";

const projectScope = (accountId: string, workbenchId: string) => canonicalJson([accountId, workbenchId]);

export const projectMoveSnapshotSchema = z.array(
  z.strictObject({
    fromAccountId: identitySchema,
    workbenchId: identitySchema,
    toAccountId: identitySchema,
    operationId: identitySchema,
    requestedBy: identitySchema,
    state: z.enum(["started", "finished"]),
    requestedAt: z.iso.datetime(),
  }),
);
export const teamSnapshotSchema = z.array(
  z.strictObject({
    accountId: identitySchema,
    name: teamNameSchema,
    membersOpenAllProjects: z.literal(true).optional(),
  }),
);

/** A move that the relay has not started is left out. Its owner can ask for it again. */
export const captureProjectMoves = async (transaction: ManagerTransaction) => {
  const rows = await transaction
    .select()
    .from(projectMoves)
    .where(ne(projectMoves.state, "requested"))
    .orderBy(asc(projectMoves.fromAccountId), asc(projectMoves.workbenchId));
  return rows.length
    ? { projectMoves: rows.map((row) => ({ ...row, requestedAt: row.requestedAt.toISOString() })) }
    : {};
};

interface SpaceKeyRow {
  accountId: string;
  workbenchId: string;
  space: string;
  ownerId?: string;
  generation: number;
  secret: string;
}
export const spaceKeyIdentity = (row: SpaceKeyRow) =>
  canonicalJson([row.accountId, row.workbenchId, row.space, row.ownerId ?? "", row.generation]);

/** The snapshot's keys that have the identity of a stored key but another secret. */
export const conflictingKeys = async <T extends SpaceKeyRow>(transaction: ManagerTransaction, keys: T[]) => {
  const known = new Map((await transaction.select().from(spaceKeys)).map((row) => [spaceKeyIdentity(row), row.secret]));
  return keys.filter((row) => (known.get(spaceKeyIdentity(row)) ?? row.secret) !== row.secret);
};

/**
 * Leaves out the keys of a place that a project moved into after the snapshot, when they belong to an unrelated
 * older copy there. Only that copy's keys conflict with the stored ones. The move replaced it, so its keys open
 * nothing any more. All other keys stay, because the snapshot can also be newer than the database.
 */
export const withoutReplacedKeys = async <
  T extends {
    keys: SpaceKeyRow[];
    projectMoves?: z.infer<typeof projectMoveSnapshotSchema>;
  },
>(
  transaction: ManagerTransaction,
  snapshot: T,
): Promise<T> => {
  const known = new Set(
    snapshot.projectMoves?.flatMap((row) => (row.state === "finished" ? [row.operationId] : [])) ?? [],
  );
  const rows = await transaction.select().from(projectMoves).where(eq(projectMoves.state, "finished"));
  const replaced = new Set(
    rows.flatMap((row) => (known.has(row.operationId) ? [] : [projectScope(row.toAccountId, row.workbenchId)])),
  );
  const unrelated = new Set(
    (await conflictingKeys(transaction, snapshot.keys))
      .map((key) => projectScope(key.accountId, key.workbenchId))
      .filter((place) => replaced.has(place)),
  );
  return {
    ...snapshot,
    keys: snapshot.keys.filter((key) => !unrelated.has(projectScope(key.accountId, key.workbenchId))),
  };
};

/** Returns whether a project moved away from a place, so an older snapshot cannot put it back there. */
export const restoreProjectMoves = async (
  transaction: ManagerTransaction,
  snapshot: z.infer<typeof projectMoveSnapshotSchema> = [],
) => {
  const present = new Set(
    (await transaction.select().from(workbenches)).map(({ accountId, id }) => projectScope(accountId, id)),
  );
  for (const row of snapshot) {
    // The project came back after this snapshot.
    if (present.has(projectScope(row.fromAccountId, row.workbenchId))) continue;
    await transaction
      .insert(projectMoves)
      .values({ ...row, requestedAt: new Date(row.requestedAt) })
      .onConflictDoNothing();
  }
  const rows = await transaction.select().from(projectMoves);
  const left = new Set(
    rows.flatMap((row) => (row.state === "finished" ? [projectScope(row.fromAccountId, row.workbenchId)] : [])),
  );
  return (accountId: string, workbenchId: string) => left.has(projectScope(accountId, workbenchId));
};

// The default stays out of a snapshot, so an older account manager can still restore one that does not use it.
export const snapshotTeam = ({ membersOpenAllProjects, ...row }: typeof teams.$inferSelect) => ({
  ...row,
  ...(membersOpenAllProjects && { membersOpenAllProjects }),
});
