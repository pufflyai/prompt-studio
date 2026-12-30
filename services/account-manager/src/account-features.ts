import { and, eq, exists, or, type SQLWrapper, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";
import { account, user } from "./auth-schema";
import { accountFeatureSchema } from "./contracts";
import { cloudAccessSetting, type ManagerDatabase, type ManagerTransaction } from "./database";
import { googleIssuer } from "./provider-identity";
import { accountFeatures, accounts, subscriptions, teamMembers } from "./schema";
import { withAccountTransaction } from "./transactions";

type Reader = Pick<ManagerDatabase, "select">;

export const subscriptionPaid = or(
  eq(subscriptions.state, "active"),
  and(eq(subscriptions.state, "late"), sql`${subscriptions.pausesOn} > now()`),
);

/** A subscription covers the person who pays, the teams they own and everyone in those teams. */
const coveredBySubscription = (db: Reader, accountId: string | SQLWrapper) => {
  const owner = alias(teamMembers, "paid_team_owner");
  const member = alias(teamMembers, "paid_team_member");
  const inTeam = db
    .select()
    .from(member)
    .where(and(eq(member.accountId, owner.accountId), eq(member.userId, accountId)));
  const ownedTeam = db
    .select()
    .from(owner)
    .where(
      and(
        eq(owner.userId, subscriptions.accountId),
        eq(owner.role, "owner"),
        or(eq(owner.accountId, accountId), exists(inTeam)),
      ),
    );
  return exists(
    db
      .select()
      .from(subscriptions)
      .where(and(subscriptionPaid, or(eq(subscriptions.accountId, accountId), exists(ownedTeam)))),
  );
};

/** An operator turned Cloud on for this account. */
export const relayGranted = (db: Reader, accountId: string | SQLWrapper) =>
  sql<boolean>`${exists(
    db
      .select()
      .from(accountFeatures)
      .where(and(eq(accountFeatures.accountId, accountId), eq(accountFeatures.feature, "relay"))),
  )}`;

export const relayEnabled = (db: Reader, accountId: string | SQLWrapper) =>
  sql<boolean>`(coalesce(current_setting(${cloudAccessSetting}, true), '') = 'everyone' or ${relayGranted(db, accountId)}
    or ${coveredBySubscription(db, accountId)})`;

export const readAccountFeatures = async (db: Reader, accountId: string) => {
  const [account] = await db
    .select({ relay: relayEnabled(db, accountId) })
    .from(accounts)
    .where(eq(accounts.id, accountId));
  return { relay: account?.relay ?? false };
};

export class AccountFeatureDenied extends Error {}

export const requireRelay = async (db: Reader, accountId: string) => {
  if (!(await readAccountFeatures(db, accountId)).relay)
    throw new AccountFeatureDenied("Cloud early access is not enabled for this account");
};

export const setAccountFeatureInTransaction = async (
  transaction: ManagerTransaction,
  input: z.infer<typeof accountFeatureSchema>,
) => {
  const intent = accountFeatureSchema.parse(input);
  const [known] = await transaction.select({ id: accounts.id }).from(accounts).where(eq(accounts.id, intent.accountId));
  if (!known) throw new Error("Unknown account");
  const { accountId, feature } = intent;
  if (intent.enabled) await transaction.insert(accountFeatures).values({ accountId, feature }).onConflictDoNothing();
  else
    await transaction
      .delete(accountFeatures)
      .where(and(eq(accountFeatures.accountId, accountId), eq(accountFeatures.feature, feature)));
};

/** The one account a verified Google email signed in to. Operators name accounts by email. */
export const findAccountIdByEmail = async (db: Pick<ManagerDatabase, "selectDistinct">, address: string) => {
  const email = z.email().parse(address.trim());
  const matches = await db
    .selectDistinct({ accountId: accounts.id })
    .from(accounts)
    .innerJoin(account, and(eq(account.providerId, "google"), eq(account.accountId, accounts.ownerSubject)))
    .innerJoin(user, eq(user.id, account.userId))
    .where(
      and(
        eq(accounts.ownerIssuer, googleIssuer),
        sql`lower(${user.email}) = ${email.toLowerCase()}`,
        eq(user.emailVerified, true),
      ),
    );
  if (matches.length !== 1)
    throw new Error("No unique account with that verified Google email. The person must sign in once first.");
  return matches[0].accountId;
};

export const setAccountFeature = async (
  db: ManagerDatabase,
  input: ({ email: string } | { accountId: string }) & { feature: "relay"; enabled: boolean },
) => {
  const accountId = "email" in input ? await findAccountIdByEmail(db, input.email) : input.accountId;
  await withAccountTransaction(db, accountId, (transaction) =>
    setAccountFeatureInTransaction(transaction, { accountId, feature: input.feature, enabled: input.enabled }),
  );
  return { accountId, feature: input.feature, enabled: input.enabled };
};
