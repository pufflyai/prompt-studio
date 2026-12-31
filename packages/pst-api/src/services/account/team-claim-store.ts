import { identitySchema } from "pst-sync-contracts";
import { z } from "zod";
import { readPrivateFile, serializeNativeWrite, writePrivateFile } from "./private-file";

const claimSchema = z.strictObject({ projectId: identitySchema, accountId: identitySchema, managerOrigin: z.string() });
type TeamClaim = z.infer<typeof claimSchema>;

/**
 * Projects of this device that a team was asked to take. Cloud can take one whose answer never arrives; the device
 * then recognizes it in the team's list. Until it is there, the project is local, so nothing else may read this.
 */
export const createTeamClaimStore = (accountFile: string) => {
  const path = `${accountFile}.team-claims.json`;
  const read = () => readPrivateFile(path, z.array(claimSchema), []);
  const same = (left: TeamClaim, right: TeamClaim) =>
    left.projectId === right.projectId &&
    left.accountId === right.accountId &&
    left.managerOrigin === right.managerOrigin;
  /** Without a team, every claim on the project ends. */
  const withdraw = (projectId: string, accountId?: string) =>
    serializeNativeWrite(path, async () => {
      const claims = await read();
      const kept = claims.filter(
        (claim) => claim.projectId !== projectId || (accountId !== undefined && claim.accountId !== accountId),
      );
      if (kept.length !== claims.length) await writePrivateFile(path, kept);
    });
  return {
    /** Keeps claims of teams that were asked before. One of them can have the project if this team refuses it. */
    claim: (claim: TeamClaim) =>
      serializeNativeWrite(path, async () => {
        const others = (await read()).filter((row) => !same(row, claim));
        await writePrivateFile(path, [...others, claimSchema.parse(claim)]);
      }),
    withdraw,
    has: (claim: TeamClaim) => serializeNativeWrite(path, async () => (await read()).some((row) => same(row, claim))),
  };
};
