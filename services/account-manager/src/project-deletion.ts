import { and, asc, eq, ne, sql } from "drizzle-orm";
import type { ProjectDeletionAcknowledgement, ProjectDeletionStatus } from "pst-sync-contracts";
import { requireRelay } from "./account-features";
import type { WorkbenchInput } from "./contracts";
import type { ManagerDatabase, ManagerTransaction } from "./database";
import { projectDeletions, projectMoves, spaceKeys, workbenches } from "./schema";
import { withAccountTransaction } from "./transactions";

type Deletion = typeof projectDeletions.$inferSelect;
const status = (row: Deletion): ProjectDeletionStatus => ({
  workbenchId: row.workbenchId,
  operationId: row.operationId,
  startedAt: row.startedAt.toISOString(),
  state: row.state,
  completedAt: row.completedAt?.toISOString() ?? null,
});

const scope = (input: WorkbenchInput) =>
  and(eq(projectDeletions.accountId, input.accountId), eq(projectDeletions.workbenchId, input.workbenchId));

const find = async (transaction: ManagerTransaction, input: WorkbenchInput, requestedBy?: string) => {
  const [row] = await transaction
    .select()
    .from(projectDeletions)
    .where(and(scope(input), requestedBy === undefined ? undefined : eq(projectDeletions.requestedBy, requestedBy)));
  return row;
};

/** A project cannot sync in the requested place. The status is the HTTP answer for the device. */
export class ProjectRefused extends Error {
  constructor(
    message: string,
    readonly status: 409 | 410 | 503,
  ) {
    super(message);
  }
}

export class ProjectRetired extends ProjectRefused {
  constructor() {
    super("This cloud project identity has been permanently retired", 410);
  }
}

export const assertProjectCanSync = async (transaction: ManagerTransaction, input: WorkbenchInput) => {
  if (await find(transaction, input)) throw new ProjectRetired();
};

const moveFrom = (input: WorkbenchInput) =>
  and(eq(projectMoves.fromAccountId, input.accountId), eq(projectMoves.workbenchId, input.workbenchId));

/** The relay keeps a moved project's data for its new place, so only another move can bring it back. */
export const assertProjectNotMoved = async (transaction: ManagerTransaction, input: WorkbenchInput) => {
  const [move] = await transaction.select({ state: projectMoves.state }).from(projectMoves).where(moveFrom(input));
  if (move?.state === "finished")
    throw new ProjectRefused("This project moved to another place. Move it back to sync it here", 409);
};

/** The arriving project replaces what the relay has in the new place, so nothing may start syncing there first. */
export const assertNoProjectArriving = async (transaction: ManagerTransaction, input: WorkbenchInput) => {
  const [move] = await transaction
    .select({ state: projectMoves.state })
    .from(projectMoves)
    .where(
      and(
        eq(projectMoves.toAccountId, input.accountId),
        eq(projectMoves.workbenchId, input.workbenchId),
        ne(projectMoves.state, "finished"),
      ),
    );
  if (move) throw new ProjectRefused("This project is moving here. Try again in a moment", 409);
};

/** The relay can have moved the data already, so the project still arrives in its new place. */
export const assertProjectNotMoving = async (transaction: ManagerTransaction, input: WorkbenchInput) => {
  const [move] = await transaction.select({ state: projectMoves.state }).from(projectMoves).where(moveFrom(input));
  if (move?.state === "started") throw new ProjectRefused("This project is still moving to another place", 409);
};

/** A person changed their mind before the relay started. */
export const cancelProjectMove = (transaction: ManagerTransaction, input: WorkbenchInput) =>
  transaction.delete(projectMoves).where(and(moveFrom(input), eq(projectMoves.state, "requested")));

export const readProjectDeletion = async (
  transaction: ManagerTransaction,
  input: WorkbenchInput,
  requestedBy?: string,
) => {
  const row = await find(transaction, input, requestedBy);
  return row ? status(row) : null;
};

export const listOutstandingProjectDeletions = async (
  transaction: ManagerTransaction,
  accountId: string,
  requestedBy?: string,
) => {
  const rows = await transaction
    .select()
    .from(projectDeletions)
    .where(
      and(
        eq(projectDeletions.accountId, accountId),
        ne(projectDeletions.state, "completed"),
        requestedBy === undefined ? undefined : eq(projectDeletions.requestedBy, requestedBy),
      ),
    )
    .orderBy(asc(projectDeletions.startedAt), asc(projectDeletions.operationId));
  return rows.map(status);
};

export const startProjectDeletion = async (
  transaction: ManagerTransaction,
  input: WorkbenchInput,
  requestedBy?: string,
) => {
  const existing = await find(transaction, input);
  if (existing?.state === "needs-attention") {
    const [retry] = await transaction
      .update(projectDeletions)
      .set({ state: "deleting", delivery: existing.delivery + 1 })
      .where(scope(input))
      .returning();
    return status(retry);
  }
  if (existing) return status(existing);

  await requireRelay(transaction, input.accountId);
  await cancelProjectMove(transaction, input);
  const [move] = await transaction.select({ state: projectMoves.state }).from(projectMoves).where(moveFrom(input));
  if (move?.state === "started") throw new ProjectRefused("This project is moving. Try again in a moment", 409);
  // Membership is the single gate for discovery, access renewal and issuance of space keys.
  const removed = await transaction
    .delete(workbenches)
    .where(and(eq(workbenches.accountId, input.accountId), eq(workbenches.id, input.workbenchId)))
    .returning({ id: workbenches.id });
  if (!removed.length) return null;
  // Devices still know the project in its earlier places. Its identity ends there too.
  const earlier = await transaction
    .delete(projectMoves)
    .where(
      and(
        eq(projectMoves.toAccountId, input.accountId),
        eq(projectMoves.workbenchId, input.workbenchId),
        eq(projectMoves.state, "finished"),
      ),
    )
    .returning({ accountId: projectMoves.fromAccountId });
  if (earlier.length)
    await transaction
      .insert(projectDeletions)
      .values(
        earlier.map(({ accountId }) => ({
          accountId,
          workbenchId: input.workbenchId,
          requestedBy,
          operationId: crypto.randomUUID(),
          state: "deleting" as const,
        })),
      )
      .onConflictDoNothing();
  const [row] = await transaction
    .insert(projectDeletions)
    .values({ ...input, requestedBy, operationId: crypto.randomUUID(), state: "deleting" })
    .returning();
  return status(row);
};

export const listProjectDeletionJobs = (db: ManagerDatabase) =>
  db
    .select({
      accountId: projectDeletions.accountId,
      workbenchId: projectDeletions.workbenchId,
      operationId: projectDeletions.operationId,
      delivery: projectDeletions.delivery,
    })
    .from(projectDeletions)
    .where(sql`${projectDeletions.state} = 'deleting'`)
    .orderBy(asc(projectDeletions.startedAt), asc(projectDeletions.operationId))
    .limit(50);

export const acknowledgeProjectDeletion = (db: ManagerDatabase, input: ProjectDeletionAcknowledgement) =>
  withAccountTransaction(db, input.accountId, async (transaction) => {
    const existing = await find(transaction, input);
    if (!existing || existing.operationId !== input.operationId) return null;
    if (existing.state === "completed") return status(existing);
    if (input.result === "needs-attention") {
      if (existing.delivery !== input.delivery) return status(existing);
      const [changed] = await transaction
        .update(projectDeletions)
        .set({ state: "needs-attention" })
        .where(scope(input))
        .returning();
      return status(changed);
    }
    await transaction
      .delete(spaceKeys)
      .where(and(eq(spaceKeys.accountId, input.accountId), eq(spaceKeys.workbenchId, input.workbenchId)));
    const [changed] = await transaction
      .update(projectDeletions)
      .set({ state: "completed", completedAt: sql`clock_timestamp()` })
      .where(scope(input))
      .returning();
    return status(changed);
  });
