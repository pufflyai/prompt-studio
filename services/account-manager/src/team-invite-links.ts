import { and, eq, gt, isNotNull, sql } from "drizzle-orm";
import type { TeamInviteLinkInput } from "pst-sync-contracts";
import { cloudRules } from "./cloud-rules";
import { createCredential, digestCredential } from "./credential";
import type { ManagerTransaction } from "./database";
import { ProjectRefused } from "./project-deletion";
import { teamInvitations, teamMembers, workbenches } from "./schema";
import { TeamMembershipDenied } from "./teams";

const lifetimeMs = 7 * 24 * 60 * 60 * 1000;
export const inviteLinkPlaces = 10;

export const deadInviteLink = "This link no longer works. Ask for a new one.";

/**
 * Only a digest of each link is stored, so an earlier link cannot be shown again. A new link leaves earlier ones
 * working, because someone may already have received one. A reset stops them all.
 */
export const createTeamInviteLink = async (
  transaction: ManagerTransaction,
  accountId: string,
  { workbenchId, reset }: TeamInviteLinkInput,
) => {
  if (workbenchId !== undefined) {
    const [project] = await transaction
      .select({ id: workbenches.id })
      .from(workbenches)
      .where(and(eq(workbenches.accountId, accountId), eq(workbenches.id, workbenchId)));
    if (!project) throw new ProjectRefused("This project is not in the team", 409);
  }
  // Stopping links that leaked works in a full team too. Whoever uses the new link still needs a place.
  const places = reset
    ? await cloudRules().placesToInvite(transaction, accountId)
    : await cloudRules().requirePlaceToInvite(transaction, accountId);
  const usesLeft = Math.min(Math.max(places, 1), inviteLinkPlaces);
  if (reset)
    await transaction
      .update(teamInvitations)
      .set({ state: "canceled" })
      .where(
        and(
          eq(teamInvitations.accountId, accountId),
          eq(teamInvitations.state, "pending"),
          isNotNull(teamInvitations.usesLeft),
        ),
      );
  const id = crypto.randomUUID();
  const secret = createCredential();
  const expiresAt = new Date(Date.now() + lifetimeMs);
  await transaction.insert(teamInvitations).values({
    id,
    accountId,
    digest: digestCredential(secret),
    expiresAt,
    state: "pending",
    usesLeft,
    workbenchId,
  });
  return { id, secret, expiresAt: expiresAt.toISOString(), usesLeft };
};

// The caller holds the team lock. The condition still refuses a place that is not there.
export const takeInviteLinkPlace = async (transaction: ManagerTransaction, id: string) => {
  const [taken] = await transaction
    .update(teamInvitations)
    .set({ usesLeft: sql`${teamInvitations.usesLeft} - 1` })
    .where(and(eq(teamInvitations.id, id), gt(teamInvitations.usesLeft, 0)))
    .returning({ id: teamInvitations.id });
  if (!taken) throw new TeamMembershipDenied(deadInviteLink);
};

export const isTeamMember = async (transaction: ManagerTransaction, accountId: string, userId: string) => {
  const [member] = await transaction
    .select({ userId: teamMembers.userId })
    .from(teamMembers)
    .where(and(eq(teamMembers.accountId, accountId), eq(teamMembers.userId, userId)));
  return Boolean(member);
};
