import { and, asc, eq, gt, isNull } from "drizzle-orm";
import { cloudRules } from "./cloud-rules";
import { createCredential, digestCredential } from "./credential";
import type { ManagerTransaction } from "./database";
import { teamInvitations } from "./schema";

const codeRecipient = () =>
  and(
    isNull(teamInvitations.email),
    isNull(teamInvitations.microsoftTenantId),
    isNull(teamInvitations.microsoftObjectId),
  );

export const createTeamInviteCode = async (transaction: ManagerTransaction, accountId: string) => {
  await cloudRules().requirePlaceToInvite(transaction, accountId);
  const id = crypto.randomUUID();
  const code = createCredential();
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
  await transaction.insert(teamInvitations).values({
    id,
    accountId,
    digest: digestCredential(code),
    expiresAt,
    state: "pending",
  });
  return { id, code, expiresAt: expiresAt.toISOString() };
};

export const listTeamInviteCodes = async (transaction: ManagerTransaction, accountId: string) => {
  const rows = await transaction
    .select({ id: teamInvitations.id, expiresAt: teamInvitations.expiresAt })
    .from(teamInvitations)
    .where(
      and(
        eq(teamInvitations.accountId, accountId),
        eq(teamInvitations.state, "pending"),
        gt(teamInvitations.expiresAt, new Date()),
        codeRecipient(),
        isNull(teamInvitations.usesLeft),
      ),
    )
    .orderBy(asc(teamInvitations.expiresAt), asc(teamInvitations.id));
  return rows.map(({ id, expiresAt }) => ({ id, expiresAt: expiresAt.toISOString() }));
};

/**
 * A removed member must not reuse an outstanding code or link through a fresh identity. Someone who leaves by
 * themselves does not stop a link that others still need. The owner can reset it.
 */
export const cancelTeamInviteCodes = (transaction: ManagerTransaction, accountId: string, left = false) =>
  transaction
    .update(teamInvitations)
    .set({ state: "canceled" })
    .where(
      and(
        eq(teamInvitations.accountId, accountId),
        eq(teamInvitations.state, "pending"),
        codeRecipient(),
        left ? isNull(teamInvitations.usesLeft) : undefined,
      ),
    );
