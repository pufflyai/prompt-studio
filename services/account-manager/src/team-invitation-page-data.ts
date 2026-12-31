import { and, eq } from "drizzle-orm";
import { digestCredential } from "./credential";
import type { ManagerDatabase, ManagerTransaction } from "./database";
import { projectMembers, teams } from "./schema";
import { acceptTeamInvitation, inspectTeamInvitation, listTeamMembers, readInvitation } from "./team-invitations";

type ReadProfile = (transaction: ManagerTransaction, accountId: string) => Promise<{ email: string } | undefined>;

type BeforeSignIn = {
  provider?: "google" | "microsoft";
  link?: true;
  state?: "canceled";
  teamName?: string;
  inviter?: string;
};

const inviterOf = async (transaction: ManagerTransaction, accountId: string) => {
  const owner = (await listTeamMembers(transaction, accountId)).find(({ role }) => role === "owner");
  // Without a profile the name is an account id, which tells an invited person nothing.
  return owner && owner.name !== owner.userId ? owner.name : undefined;
};

/**
 * What the page shows before sign-in. A link names the team, because whoever holds it can join.
 * A personal invitation or a code only says which account to sign in with.
 */
export const describeInvitationBeforeSignIn = (db: ManagerDatabase, secret: string): Promise<BeforeSignIn> =>
  db.transaction(async (transaction) => {
    const row = await readInvitation(transaction, digestCredential(secret));
    if (!row) return {};
    const { accountId, email, expiresAt, microsoftObjectId, state, usesLeft } = row.invitation;
    if (microsoftObjectId !== null) return { provider: "microsoft" };
    if (email !== null) return { provider: "google" };
    if (usesLeft === null) return {};
    if (state !== "pending" || usesLeft === 0 || expiresAt.getTime() <= Date.now())
      return { link: true, state: "canceled" };
    return { link: true, teamName: row.teamName, inviter: await inviterOf(transaction, accountId) };
  });

/** The page adds this to the app's answer. Installed apps refuse fields they do not know. */
const pageDetails = async (transaction: ManagerTransaction, userId: string, secret: string, joined: boolean) => {
  const row = await readInvitation(transaction, digestCredential(secret));
  if (!row) return {};
  const { accountId, usesLeft, workbenchId } = row.invitation;
  const [team] = await transaction
    .select({ all: teams.membersOpenAllProjects })
    .from(teams)
    .where(eq(teams.accountId, accountId));
  const [project] =
    joined && workbenchId !== null
      ? await transaction
          .select({ id: projectMembers.workbenchId })
          .from(projectMembers)
          .where(
            and(
              eq(projectMembers.accountId, accountId),
              eq(projectMembers.workbenchId, workbenchId),
              eq(projectMembers.userId, userId),
            ),
          )
      : [];
  return {
    link: usesLeft !== null,
    teamName: row.teamName,
    inviter: await inviterOf(transaction, accountId),
    opensAllProjects: Boolean(team?.all),
    projectId: project?.id,
  };
};

export const inspectInvitationForPage = async (
  transaction: ManagerTransaction,
  userId: string,
  secret: string,
  readProfile: ReadProfile,
) => {
  const { teamName, ...view } = await inspectTeamInvitation(transaction, userId, secret);
  const signedInAs = (await readProfile(transaction, userId))?.email;
  if (view.state === "pending" || view.state === "joined")
    return { ...view, ...(await pageDetails(transaction, userId, secret, view.state === "joined")), signedInAs };
  // A link that no longer works, also one that leaked, tells nothing about the team.
  const row = await readInvitation(transaction, digestCredential(secret));
  const link = row !== undefined && row.invitation.usesLeft !== null;
  return { ...view, link, ...(!link && { teamName }), signedInAs };
};

export const acceptInvitationForPage = async (transaction: ManagerTransaction, userId: string, secret: string) => ({
  ...(await acceptTeamInvitation(transaction, userId, secret)),
  ...(await pageDetails(transaction, userId, secret, true)),
});
