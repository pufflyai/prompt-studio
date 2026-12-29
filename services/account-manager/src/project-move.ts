import { and, asc, eq, inArray, lte, sql } from "drizzle-orm";
import { identitySchema, type ProjectClearJob, type ProjectMove } from "pst-sync-contracts";
import { requireRelay } from "./account-features";
import type { WorkbenchInput } from "./contracts";
import type { ManagerDatabase, ManagerTransaction } from "./database";
import { assertProjectCanSync, ProjectRefused } from "./project-deletion";
import { projectClears, spaceKeys, teamMembers, workbenches } from "./schema";
import { rotateProjectSharedKeys } from "./space-keys";
import { grantNewTeamProject } from "./team-project-access";
import { TeamMembershipDenied } from "./teams";
import { lockAccount, withAccountTransaction } from "./transactions";

const clearOf = (input: WorkbenchInput) =>
  and(eq(projectClears.accountId, input.accountId), eq(projectClears.workbenchId, input.workbenchId));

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
    .select({ accountId: workbenches.accountId, movedFrom: workbenches.movedFrom })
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
  return { synced, keys: keys.map(({ accountId }) => accountId) };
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
};

/**
 * Puts a project in another place: the person's own devices or a team they own. It commits as a whole, so the
 * project always syncs in exactly one place. Every device keeps its copy, and any of them fills the new place.
 */
export const moveProject = async (
  transaction: ManagerTransaction,
  userId: string,
  to: WorkbenchInput,
  canClear: boolean,
): Promise<ProjectMove> => {
  const accountId = identitySchema.parse(to.accountId);
  const workbenchId = identitySchema.parse(to.workbenchId);
  const owned = await lockOwnedAccounts(transaction, userId);
  if (!owned.includes(accountId)) throw new TeamMembershipDenied("Only the team owner can add a project to the team");
  await requireRelay(transaction, accountId);
  const { synced, keys } = await findProject(transaction, owned, workbenchId);
  if (synced.some((place) => place.accountId === accountId)) return { state: "moved" };
  await assertProjectCanSync(transaction, to);

  const current = synced[0];
  // A project that was only paused here still belongs here.
  const from = current?.accountId ?? (keys.includes(accountId) ? undefined : keys[0]);
  const [old] = await transaction.select().from(projectClears).where(clearOf(to));
  if (old || (from && keys.includes(accountId))) {
    if (!canClear)
      throw new ProjectRefused("This Cloud service still holds an older copy of the project and cannot clear it", 503);
    await transaction
      .insert(projectClears)
      .values({ ...to, operationId: crypto.randomUUID(), dueAt: sql`clock_timestamp()` })
      .onConflictDoUpdate({
        target: [projectClears.accountId, projectClears.workbenchId],
        set: { dueAt: sql`least(${projectClears.dueAt}, clock_timestamp())` },
      });
    return { state: "preparing" };
  }

  const movedFrom = [...new Set([...(current?.movedFrom ?? []), ...(from ? [from] : [])])].filter(
    (id) => id !== accountId,
  );
  await transaction.insert(workbenches).values({ accountId, id: workbenchId, movedFrom });
  if (from) {
    await transaction.delete(workbenches).where(and(eq(workbenches.accountId, from), eq(workbenches.id, workbenchId)));
    await moveKeys(transaction, from, to, userId);
    // Until then the old copy is a safety net while devices fill the new place.
    await transaction.insert(projectClears).values({
      accountId: from,
      workbenchId,
      operationId: crypto.randomUUID(),
      dueAt: sql`clock_timestamp() + interval '7 days'`,
    });
  }
  if (accountId !== userId) await grantNewTeamProject(transaction, to, userId);
  return { state: "moved" };
};

export const listProjectClearJobs = (db: ManagerDatabase): Promise<ProjectClearJob[]> =>
  db
    .select({
      accountId: projectClears.accountId,
      workbenchId: projectClears.workbenchId,
      operationId: projectClears.operationId,
    })
    .from(projectClears)
    .where(lte(projectClears.dueAt, sql`clock_timestamp()`))
    .orderBy(asc(projectClears.dueAt))
    .limit(50);

export const acknowledgeProjectClear = (db: ManagerDatabase, job: ProjectClearJob) =>
  withAccountTransaction(db, job.accountId, async (transaction) => {
    const [cleared] = await transaction
      .delete(projectClears)
      .where(and(clearOf(job), eq(projectClears.operationId, job.operationId)))
      .returning({ workbenchId: projectClears.workbenchId });
    if (!cleared) return;
    // Nothing on the relay is sealed with keys that stayed behind.
    await transaction
      .delete(spaceKeys)
      .where(and(eq(spaceKeys.accountId, job.accountId), eq(spaceKeys.workbenchId, job.workbenchId)));
  });
