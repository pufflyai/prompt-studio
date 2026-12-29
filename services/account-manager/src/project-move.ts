import { and, asc, eq, inArray, ne, sql } from "drizzle-orm";
import { identitySchema, type ProjectMove, type ProjectMoveJob } from "pst-sync-contracts";
import { AccountFeatureDenied, requireRelay } from "./account-features";
import type { WorkbenchInput } from "./contracts";
import type { ManagerDatabase, ManagerTransaction } from "./database";
import {
  assertProjectCanSync,
  assertProjectNotMoved,
  cancelProjectMove,
  ProjectRefused,
  ProjectRetired,
} from "./project-deletion";
import { projectMoves, spaceKeys, teamMembers, workbenches } from "./schema";
import { rotateOtherPrivateKeys, rotateProjectSharedKeys } from "./space-keys";
import { grantNewTeamProject } from "./team-project-access";
import { TeamMembershipDenied } from "./teams";
import { lockAccount, withAccountTransaction } from "./transactions";

type Move = typeof projectMoves.$inferSelect;

/** A person's own account and the teams they own, locked in the order that device removal uses. */
const lockOwnedAccounts = async (transaction: ManagerTransaction, userId: string) => {
  const teams = await transaction
    .select({ id: teamMembers.accountId })
    .from(teamMembers)
    .where(and(eq(teamMembers.userId, userId), eq(teamMembers.role, "owner")))
    .orderBy(asc(teamMembers.accountId));
  for (const { id } of teams) await lockAccount(transaction, id);
  return [userId, ...teams.map(({ id }) => id)];
};

/** Where a project syncs, and where its keys are when it does not sync now. Its keys are in one account only. */
const findProject = async (transaction: ManagerTransaction, accountIds: string[], workbenchId: string) => {
  const synced = await transaction
    .select({ accountId: workbenches.accountId })
    .from(workbenches)
    .where(and(inArray(workbenches.accountId, accountIds), eq(workbenches.id, workbenchId)));
  const keys = await transaction
    .selectDistinct({ accountId: spaceKeys.accountId })
    .from(spaceKeys)
    .where(
      and(
        inArray(spaceKeys.accountId, accountIds),
        eq(spaceKeys.workbenchId, workbenchId),
        eq(spaceKeys.space, "project"),
      ),
    );
  return { synced: synced.map(({ accountId }) => accountId), keys: keys.map(({ accountId }) => accountId) };
};

// A device reads its saved history with the keys that sealed it, so they move with the project. A personal
// account addresses its owner's private keys without an owner; a team addresses them by user.
const moveKeys = async (transaction: ManagerTransaction, from: string, to: WorkbenchInput, userId: string) => {
  const own = and(eq(spaceKeys.space, "personal"), eq(spaceKeys.ownerId, from === userId ? "" : userId));
  await transaction
    .update(spaceKeys)
    .set({
      accountId: to.accountId,
      ownerId: sql`case when ${own} then ${to.accountId === userId ? "" : userId} else ${spaceKeys.ownerId} end`,
    })
    .where(and(eq(spaceKeys.accountId, from), eq(spaceKeys.workbenchId, to.workbenchId)));
  // People who could read it in the old place cannot read what is written from now on.
  await rotateProjectSharedKeys(transaction, to.accountId, [to.workbenchId]);
  if (from === userId) await rotateOtherPrivateKeys(transaction, to, userId);
};

const addProject = async (
  transaction: ManagerTransaction,
  { accountId, workbenchId }: WorkbenchInput,
  userId: string,
) => {
  await transaction.insert(workbenches).values({ accountId, id: workbenchId }).onConflictDoNothing();
  if (accountId !== userId) await grantNewTeamProject(transaction, { accountId, workbenchId }, userId);
};

/**
 * Puts a project in another place: the person's own devices or a team they own. A project that Cloud already stores
 * keeps syncing where it is until the relay has moved its data, and then changes place in one transaction.
 */
export const moveProject = async (
  transaction: ManagerTransaction,
  userId: string,
  to: WorkbenchInput,
  relayMoves: boolean,
): Promise<ProjectMove> => {
  const accountId = identitySchema.parse(to.accountId);
  const workbenchId = identitySchema.parse(to.workbenchId);
  const owned = await lockOwnedAccounts(transaction, userId);
  if (!owned.includes(accountId)) throw new TeamMembershipDenied("Only the team owner can add a project to the team");
  await requireRelay(transaction, accountId);
  const [active] = await transaction
    .select()
    .from(projectMoves)
    .where(
      and(
        inArray(projectMoves.fromAccountId, owned),
        eq(projectMoves.workbenchId, workbenchId),
        ne(projectMoves.state, "finished"),
      ),
    );
  if (active?.toAccountId === accountId) return { state: "moving" };
  // The relay can have moved the data already. Saying "moving" here would lose the new choice without a word.
  if (active?.state === "started") throw new ProjectRefused("This project is still moving to another place", 409);
  if (active) await cancelProjectMove(transaction, { accountId: active.fromAccountId, workbenchId });

  const { synced, keys } = await findProject(transaction, owned, workbenchId);
  if (synced.includes(accountId)) return { state: "moved" };
  await assertProjectCanSync(transaction, to);
  const [left] = await transaction
    .select({ accountId: projectMoves.toAccountId })
    .from(projectMoves)
    .where(
      and(
        eq(projectMoves.fromAccountId, accountId),
        eq(projectMoves.workbenchId, workbenchId),
        inArray(projectMoves.toAccountId, owned),
      ),
    );
  // A project that was only paused here still belongs here. One that left can be paused before it had any keys.
  const from = synced[0] ?? left?.accountId ?? (keys.includes(accountId) ? undefined : keys[0]);
  if (!from) {
    await assertProjectNotMoved(transaction, to);
    await addProject(transaction, to, userId);
    return { state: "moved" };
  }
  if (!relayMoves) throw new ProjectRefused("This Cloud service cannot move projects that it already stores", 503);
  await transaction.insert(projectMoves).values({
    fromAccountId: from,
    workbenchId,
    toAccountId: accountId,
    operationId: crypto.randomUUID(),
    requestedBy: userId,
    state: "requested",
  });
  return { state: "moving" };
};

export const listProjectMoveJobs = (db: ManagerDatabase): Promise<ProjectMoveJob[]> =>
  db
    .select({
      operationId: projectMoves.operationId,
      workbenchId: projectMoves.workbenchId,
      fromAccountId: projectMoves.fromAccountId,
      toAccountId: projectMoves.toAccountId,
    })
    .from(projectMoves)
    .where(ne(projectMoves.state, "finished"))
    .orderBy(asc(projectMoves.requestedAt), asc(projectMoves.operationId))
    .limit(50);

/** Moves that this person asked for and that did not finish yet, so each of their devices can show them. */
export const listUnfinishedMoves = (db: Pick<ManagerDatabase, "select">, userId: string) =>
  db
    .select({ workbenchId: projectMoves.workbenchId, toAccountId: projectMoves.toAccountId })
    .from(projectMoves)
    .where(and(eq(projectMoves.requestedBy, userId), ne(projectMoves.state, "finished")))
    .orderBy(asc(projectMoves.workbenchId));

const readMove = async (db: Pick<ManagerDatabase, "select">, operationId: string) =>
  (await db.select().from(projectMoves).where(eq(projectMoves.operationId, operationId)))[0];

const stillAllowed = async (transaction: ManagerTransaction, move: Move, owned: string[]) => {
  if (!owned.includes(move.fromAccountId) || !owned.includes(move.toAccountId)) return false;
  try {
    await requireRelay(transaction, move.toAccountId);
    await assertProjectCanSync(transaction, { accountId: move.toAccountId, workbenchId: move.workbenchId });
    return true;
  } catch (error) {
    if (error instanceof AccountFeatureDenied || error instanceof ProjectRetired) return false;
    throw error;
  }
};

/** The last moment at which a move can be refused. After this, the relay moves the data. */
export const startProjectMove = async (db: ManagerDatabase, operationId: string) => {
  const requested = await readMove(db, operationId);
  if (!requested) return false;
  return withAccountTransaction(db, requested.requestedBy, async (transaction) => {
    const owned = await lockOwnedAccounts(transaction, requested.requestedBy);
    const move = await readMove(transaction, operationId);
    if (move?.state !== "requested") return move?.state === "started";
    if (!(await stillAllowed(transaction, move, owned))) {
      await transaction.delete(projectMoves).where(eq(projectMoves.operationId, operationId));
      return false;
    }
    await transaction.update(projectMoves).set({ state: "started" }).where(eq(projectMoves.operationId, operationId));
    return true;
  });
};

/** The relay has moved the data. The project, its keys and its members change place together. */
export const finishProjectMove = async (db: ManagerDatabase, operationId: string) => {
  const started = await readMove(db, operationId);
  if (!started) return false;
  const { requestedBy: userId, workbenchId, fromAccountId, toAccountId } = started;
  return withAccountTransaction(db, userId, async (transaction) => {
    for (const id of [fromAccountId, toAccountId].filter((id) => id !== userId).sort())
      await lockAccount(transaction, id);
    const move = await readMove(transaction, operationId);
    if (move?.state !== "started") return move?.state === "finished";
    const to = { accountId: toAccountId, workbenchId };
    const at = (accountId: string) => and(eq(workbenches.accountId, accountId), eq(workbenches.id, workbenchId));
    await transaction.delete(workbenches).where(at(fromAccountId));
    // The relay dropped an unrelated older copy in the new place, so nothing uses these keys.
    await transaction
      .delete(spaceKeys)
      .where(and(eq(spaceKeys.accountId, toAccountId), eq(spaceKeys.workbenchId, workbenchId)));
    await moveKeys(transaction, fromAccountId, to, userId);
    await addProject(transaction, to, userId);

    await transaction
      .delete(projectMoves)
      .where(and(eq(projectMoves.fromAccountId, toAccountId), eq(projectMoves.workbenchId, workbenchId)));
    // Every earlier place points at the new one, however often the project moves.
    await transaction
      .update(projectMoves)
      .set({ toAccountId })
      .where(and(eq(projectMoves.toAccountId, fromAccountId), eq(projectMoves.workbenchId, workbenchId)));
    await transaction.update(projectMoves).set({ state: "finished" }).where(eq(projectMoves.operationId, operationId));
    return true;
  });
};
