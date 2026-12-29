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
  const withdraw = (projectId: string) =>
    serializeNativeWrite(path, async () => {
      const claims = await read();
      const kept = claims.filter((claim) => claim.projectId !== projectId);
      if (kept.length !== claims.length) await writePrivateFile(path, kept);
    });
  return {
    claim: (claim: TeamClaim) =>
      serializeNativeWrite(path, async () => {
        const others = (await read()).filter(({ projectId }) => projectId !== claim.projectId);
        await writePrivateFile(path, [...others, claimSchema.parse(claim)]);
      }),
    withdraw,
    has: (claim: TeamClaim) =>
      serializeNativeWrite(path, async () =>
        (await read()).some(
          ({ projectId, accountId, managerOrigin }) =>
            projectId === claim.projectId && accountId === claim.accountId && managerOrigin === claim.managerOrigin,
        ),
      ),
  };
};
