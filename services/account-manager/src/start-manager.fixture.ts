import { sql } from "drizzle-orm";
import { startManager } from "./start-manager";
import { TeamMembershipDenied } from "./teams";

class TeamIsFull extends TeamMembershipDenied {
  override readonly status = 402;
}
const refuse = async () => {
  throw new TeamIsFull("This team is full");
};

// A deployment with its own rules: one account has Cloud, and nobody can join a team.
startManager((auth) => ({
  rules: {
    hasCloud: (_db, accountId) => sql`${accountId} = ${process.env.FIXTURE_ACCOUNT ?? ""}`,
    placesToInvite: async () => 0,
    requirePlaceToInvite: refuse,
    requirePlaceToJoin: refuse,
    requirePlacesToOwn: refuse,
  },
  http: async (_request, path) => (path === "/v1/own" ? Response.json({ origin: auth.origin }) : null),
  start: () => async () => console.log("own work stopped"),
}));
