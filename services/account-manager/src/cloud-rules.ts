import { type SQL, type SQLWrapper, sql } from "drizzle-orm";
import type { ManagerDatabase, ManagerTransaction } from "./database";

/**
 * What a service can add to decide who has Cloud and how many people can be in a team. Every check that refuses throws
 * `TeamMembershipDenied`. The caller holds the lock of the team.
 */
export interface CloudRules {
  /** Accounts that have Cloud, next to the ones that an operator turned on. */
  hasCloud(db: Pick<ManagerDatabase, "select">, accountId: string | SQLWrapper): SQL;
  /** How many more people can join a team. */
  placesToInvite(transaction: ManagerTransaction, teamId: string): Promise<number>;
  /** Returns the same number, and refuses if it is zero. */
  requirePlaceToInvite(transaction: ManagerTransaction, teamId: string): Promise<number>;
  requirePlaceToJoin(transaction: ManagerTransaction, teamId: string, userId: string): Promise<void>;
  /** Checks a person who just became the owner of another team. */
  requirePlacesToOwn(transaction: ManagerTransaction, userId: string): Promise<void>;
}

/** Without added rules, only grants and `CLOUD_ACCESS` decide who has Cloud, and a team has no limit. */
const noRules: CloudRules = {
  hasCloud: () => sql`false`,
  placesToInvite: async () => Number.POSITIVE_INFINITY,
  requirePlaceToInvite: async () => Number.POSITIVE_INFINITY,
  requirePlaceToJoin: async () => {},
  requirePlacesToOwn: async () => {},
};

let added = noRules;
export const cloudRules = () => added;

/** One process runs one service. A service with its own rules adds them once, before it opens the manager. */
export const addCloudRules = (rules: CloudRules) => {
  added = rules;
};
