import { and, eq, gt, inArray, isNull, lte, not, notInArray, or, sql } from "drizzle-orm";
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
 * Everyone who joins one of the payer's teams, and every new limit, waits here for the others. The row of the payer
 * cannot be the lock, because it does not exist before the first payment page. Take it after team locks.
 */
const lockPayer = (transaction: ManagerTransaction, payerId: string) =>
  transaction.execute(sql`SELECT pg_advisory_xact_lock(2, hashtext(${payerId}))`);

/**
 * The seats that this person bought, or is buying now. Undefined without a limit, such as on a service without
 * payments, after the subscription ended, or when the payment page closed without a payment.
 */
const lockSeats = async (transaction: ManagerTransaction, payerId: string) => {
  await lockPayer(transaction, payerId);
  const [row] = await transaction
    .select({ seats: subscriptions.seats })
    .from(subscriptions)
    .where(
      and(
        eq(subscriptions.accountId, payerId),
        or(inArray(subscriptions.state, ["active", "late"]), gt(subscriptions.pageEndsAt, sql`now()`)),
      ),
    );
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
  if (!payerId) return Number.POSITIVE_INFINITY;
  const seats = await lockSeats(transaction, payerId);
  if (seats === undefined) return Number.POSITIVE_INFINITY;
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
  if (!payerId) return;
  const seats = await lockSeats(transaction, payerId);
  if (seats === undefined) return;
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
  if (seats !== undefined && (await countUsedSeats(transaction, payerId)) > seats) throw new NoFreeSeat(noSeatsForTeam);
};

// Longer than all calls to the provider during one change.
const changeEnds = sql`now() + interval '5 minutes'`;

/** Returns false while another device changes the seats. */
export const startSeatChange = async (db: ManagerDatabase, payerId: string) => {
  const started = await db
    .update(subscriptions)
    .set({ changingUntil: changeEnds })
    .where(
      and(
        eq(subscriptions.accountId, payerId),
        or(isNull(subscriptions.changingUntil), lte(subscriptions.changingUntil, sql`now()`)),
      ),
    )
    .returning({ accountId: subscriptions.accountId });
  return started.length > 0;
};

/** With a new payment page, its number of seats is the limit until it closes. */
export const finishSeatChange = (db: ManagerDatabase, payerId: string, page?: { seats: number; pageEndsAt: Date }) =>
  db
    .update(subscriptions)
    // A read of the provider that started during the change must not bring the old number back.
    .set({ ...page, changingUntil: null, readAt: new Date() })
    .where(eq(subscriptions.accountId, payerId));

/**
 * Lowers the limit before the provider changes, so that nobody takes a seat that is going away. A higher number counts
 * only after the provider has it. Returns false if more people have a seat already.
 */
export const lowerSeatLimit = (db: ManagerDatabase, payerId: string, seats: number) =>
  db.transaction(async (transaction) => {
    const limit = await lockSeats(transaction, payerId);
    if ((await countUsedSeats(transaction, payerId)) > seats) return false;
    await transaction
      .update(subscriptions)
      .set({
        seats: Math.min(limit ?? seats, seats),
        // Until the payment page is there, the limit lasts as long as the change.
        pageEndsAt: sql`greatest(${subscriptions.pageEndsAt}, ${changeEnds})`,
      })
      .where(eq(subscriptions.accountId, payerId));
    return true;
  });
