import { and, asc, eq, sql } from "drizzle-orm";
import type { WorkbenchInput } from "./contracts";
import type { ManagerTransaction } from "./database";
import { accounts, projectMembers, teamMembers, teams, workbenches } from "./schema";
import { rotateProjectSharedKeys } from "./space-keys";
import { canUseTeamProject, TeamMembershipDenied } from "./teams";

const teamProject = (accountId: string, workbenchId: string) =>
  and(eq(projectMembers.accountId, accountId), eq(projectMembers.workbenchId, workbenchId));

export const teamUserProjectIds = async (transaction: ManagerTransaction, accountId: string, userId: string) =>
  (
    await transaction
      .select({ id: projectMembers.workbenchId })
      .from(projectMembers)
      .where(and(eq(projectMembers.accountId, accountId), eq(projectMembers.userId, userId)))
  ).map(({ id }) => id);

export const teamProjectGrant = async (
  transaction: ManagerTransaction,
  accountId: string,
  workbenchId: string,
  userId: string,
) => {
  const [grant] = await transaction
    .select({ grantId: projectMembers.grantId })
    .from(projectMembers)
    .where(and(teamProject(accountId, workbenchId), eq(projectMembers.userId, userId)));
  return grant?.grantId;
};

const opensAllProjects = async (transaction: ManagerTransaction, accountId: string) => {
  const [team] = await transaction
    .select({ all: teams.membersOpenAllProjects })
    .from(teams)
    .where(eq(teams.accountId, accountId));
  return Boolean(team?.all);
};

/** Who can open a project that was just added: the whole team, or in older teams only the person who added it. */
export const grantNewTeamProject = async (
  transaction: ManagerTransaction,
  { accountId, workbenchId }: WorkbenchInput,
  userId: string,
) => {
  const everyone = await opensAllProjects(transaction, accountId);
  const members = await transaction
    .select({ userId: teamMembers.userId })
    .from(teamMembers)
    .where(and(eq(teamMembers.accountId, accountId), everyone ? undefined : eq(teamMembers.userId, userId)));
  await transaction
    .insert(projectMembers)
    .values(members.map((member) => ({ accountId, workbenchId, userId: member.userId })))
    .onConflictDoNothing();
};

/** A new member of a team that shares every project opens all of them. */
export const grantTeamProjectsToMember = async (transaction: ManagerTransaction, accountId: string, userId: string) => {
  if (!(await opensAllProjects(transaction, accountId))) return;
  const projects = await transaction
    .select({ workbenchId: workbenches.id })
    .from(workbenches)
    .where(eq(workbenches.accountId, accountId));
  if (projects.length)
    await transaction
      .insert(projectMembers)
      .values(projects.map(({ workbenchId }) => ({ accountId, workbenchId, userId })))
      .onConflictDoNothing();
};

// Owners can manage grant metadata even after removing their own content access.
export const listTeamProjectAccess = (transaction: ManagerTransaction, accountId: string, assignedUserId?: string) =>
  transaction
    .select({
      workbenchId: workbenches.id,
      userIds: sql<string[]>`coalesce(array_agg(${projectMembers.userId} order by ${projectMembers.userId})
        filter (where ${projectMembers.userId} is not null), array[]::text[])`,
    })
    .from(workbenches)
    .leftJoin(
      projectMembers,
      and(eq(projectMembers.accountId, workbenches.accountId), eq(projectMembers.workbenchId, workbenches.id)),
    )
    .where(
      and(
        eq(workbenches.accountId, accountId),
        assignedUserId === undefined
          ? undefined
          : canUseTeamProject(transaction, accountId, workbenches.id, assignedUserId),
      ),
    )
    .groupBy(workbenches.id)
    .orderBy(asc(workbenches.id));

// The caller holds the owning team lock. Removal and the next shared generation commit together.
export const updateTeamProjectGrant = async (
  transaction: ManagerTransaction,
  accountId: string,
  workbenchId: string,
  userId: string,
  granted: boolean,
) => {
  const [project] = await transaction
    .select({ id: workbenches.id })
    .from(workbenches)
    .where(and(eq(workbenches.accountId, accountId), eq(workbenches.id, workbenchId)));
  if (!project) return false;
  if (await opensAllProjects(transaction, accountId))
    throw new TeamMembershipDenied("Everyone in this team can open every project");

  if (granted) {
    const [member] = await transaction
      .select({ id: teamMembers.userId })
      .from(teamMembers)
      .innerJoin(accounts, eq(accounts.id, teamMembers.userId))
      .where(and(eq(teamMembers.accountId, accountId), eq(teamMembers.userId, userId), eq(accounts.state, "active")));
    if (!member) throw new TeamMembershipDenied("Only active team members can access a team project");
    await transaction.insert(projectMembers).values({ accountId, workbenchId, userId }).onConflictDoNothing();
  } else {
    const [removed] = await transaction
      .delete(projectMembers)
      .where(and(teamProject(accountId, workbenchId), eq(projectMembers.userId, userId)))
      .returning({ userId: projectMembers.userId });
    if (removed) await rotateProjectSharedKeys(transaction, accountId, [workbenchId]);
  }
  return true;
};
