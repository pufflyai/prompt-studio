import { and, eq, gt, inArray, not, notInArray, sql } from "drizzle-orm";
import { relayGranted } from "./account-features";
import type { ManagerDatabase, ManagerTransaction } from "./database";
import { accounts, subscriptions, teamMembers } from "./schema";
import { TeamMembershipDenied } from "./teams";

type Reader = Pick<ManagerDatabase, "select">;

/** The payer bought fewer seats than this needs. */
export class NoFreeSeat extends TeamMembershipDenied {
  override readonly status = 402;
}

const noSeatToInvite = "Every seat is used. Add a seat to invite more people.";
const noSeatToJoin = "This team has no free seat. Ask its owner to add one.";
const noSeatsForTeam = "You need a seat for each person in this team before you can own it.";

/** The teams whose people need a seat. A team with an operator grant is not paid for. */
const seatedTeams = (db: Reader, payerId: string) =>
  db
    .select({ id: teamMembers.accountId })
    .from(teamMembers)
    .innerJoin(accounts, eq(accounts.id, teamMembers.accountId))
    .where(
      and(
        eq(teamMembers.userId, payerId),
        eq(teamMembers.role, "owner"),
        eq(accounts.state, "active"),
        not(relayGranted(db, teamMembers.accountId)),
      ),
    );

/** Everyone in the teams that a person owns, and that person. Someone in several of these teams uses one seat. */
export const countUsedSeats = async (db: Reader, payerId: string) => {
  const [{ others }] = await db
    .select({ others: sql<number>`count(distinct ${teamMembers.userId})::int` })
    .from(teamMembers)
    .where(and(inArray(teamMembers.accountId, seatedTeams(db, payerId)), sql`${teamMembers.userId} <> ${payerId}`));
  return others + 1;
};

/**
 * The seats that this person bought, or is buying now. Undefined without a limit, such as on a service without
 * payments. The lock makes everyone who joins one of the payer's teams wait for the others. Take it after team locks.
 */
const lockSeats = async (transaction: ManagerTransaction, payerId: string) => {
  const [row] = await transaction
    .select({ seats: subscriptions.seats })
    .from(subscriptions)
    .where(and(eq(subscriptions.accountId, payerId), gt(subscriptions.seats, 0)))
    .for("update");
  return row?.seats;
};

const payerOf = async (transaction: ManagerTransaction, teamId: string) => {
  const [owner] = await transaction
    .select({ userId: teamMembers.userId, granted: relayGranted(transaction, teamId) })
    .from(teamMembers)
    .where(and(eq(teamMembers.accountId, teamId), eq(teamMembers.role, "owner")));
  return owner && !owner.granted ? owner.userId : undefined;
};

/** How many people can still join a team: one for each free seat, and those who have a seat through another team. */
export const placesToInvite = async (transaction: ManagerTransaction, teamId: string) => {
  const payerId = await payerOf(transaction, teamId);
  const seats = payerId && (await lockSeats(transaction, payerId));
  if (!payerId || !seats) return Number.POSITIVE_INFINITY;
  const inTeam = transaction
    .select({ userId: teamMembers.userId })
    .from(teamMembers)
    .where(eq(teamMembers.accountId, teamId));
  const [{ seated }] = await transaction
    .select({ seated: sql<number>`count(distinct ${teamMembers.userId})::int` })
    .from(teamMembers)
    .where(
      and(inArray(teamMembers.accountId, seatedTeams(transaction, payerId)), notInArray(teamMembers.userId, inTeam)),
    );
  return Math.max(seats - (await countUsedSeats(transaction, payerId)), 0) + seated;
};

export const requirePlaceToInvite = async (transaction: ManagerTransaction, teamId: string) => {
  const places = await placesToInvite(transaction, teamId);
  if (places === 0) throw new NoFreeSeat(noSeatToInvite);
  return places;
};

export const requireSeatToJoin = async (transaction: ManagerTransaction, teamId: string, userId: string) => {
  const payerId = await payerOf(transaction, teamId);
  const seats = payerId && (await lockSeats(transaction, payerId));
  if (!payerId || !seats) return;
  const [seated] = await transaction
    .select({ userId: teamMembers.userId })
    .from(teamMembers)
    .where(and(eq(teamMembers.userId, userId), inArray(teamMembers.accountId, seatedTeams(transaction, payerId))))
    .limit(1);
  if (!seated && (await countUsedSeats(transaction, payerId)) >= seats) throw new NoFreeSeat(noSeatToJoin);
};

/** Checks the seats of a person who just became the owner of another team. */
export const requireSeatsToOwn = async (transaction: ManagerTransaction, payerId: string) => {
  const seats = await lockSeats(transaction, payerId);
  if (seats && (await countUsedSeats(transaction, payerId)) > seats) throw new NoFreeSeat(noSeatsForTeam);
};

/** Limits the payer's teams to this many people from now on. Returns false if more people have a seat already. */
export const limitSeats = (db: ManagerDatabase, payerId: string, seats: number) =>
  db.transaction(async (transaction) => {
    await transaction.select().from(subscriptions).where(eq(subscriptions.accountId, payerId)).for("update");
    if ((await countUsedSeats(transaction, payerId)) > seats) return false;
    // A read of the provider that started earlier must not bring the old number back.
    await transaction
      .update(subscriptions)
      .set({ seats, readAt: new Date() })
      .where(eq(subscriptions.accountId, payerId));
    return true;
  });
