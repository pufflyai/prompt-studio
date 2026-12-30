import { and, eq, exists, or, type SQLWrapper, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { type ManagerDatabase, teamMembers } from "pst-account-manager/extension";
import { subscriptions } from "./schema";

const subscriptionPaid = or(
  eq(subscriptions.state, "active"),
  and(eq(subscriptions.state, "late"), sql`${subscriptions.pausesOn} > now()`),
);

/** A subscription covers the person who pays, the teams they own and everyone in those teams. */
export const coveredBySubscription = (db: Pick<ManagerDatabase, "select">, accountId: string | SQLWrapper) => {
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
