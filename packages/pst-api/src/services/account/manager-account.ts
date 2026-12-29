import { accountScopedPath, identitySchema, projectDeletionStatusSchema } from "pst-sync-contracts";
import { z } from "zod";
import { apiLogger } from "../../lib/logger";
import { ManagerRequestDenied, managerRequest } from "./manager-client";
import { matchesDeviceAccount } from "./native-device-read";
import { type DeviceLogin, type ScopedDeviceLogin, scopedAccountId, signedInIdentity } from "./native-store";

export const managerWorkbenchesSchema = z.array(
  z.object({
    workbenchId: identitySchema,
    grantId: identitySchema.optional(),
    /** The accounts it synced in before. */
    movedFrom: z.array(identitySchema).optional(),
  }),
);
const accountSchema = z.object({
  features: z.object({ relay: z.boolean() }),
  projectDeletion: z.boolean().optional(),
  profile: z.object({ email: z.email() }).optional(),
  pausedProjects: z.array(identitySchema).optional(),
  projectMoves: z.array(z.object({ workbenchId: identitySchema, toAccountId: identitySchema })).optional(),
});

const deletionsSchema = z.array(projectDeletionStatusSchema);

type ManagerIdentity = Pick<ScopedDeviceLogin, "managerOrigin" | "accountId" | "deviceId" | "userId"> & {
  credential: string;
};
export const matchesManagerLogin = (snapshot: ManagerIdentity | undefined, login: DeviceLogin | null) =>
  Boolean(
    snapshot &&
      login &&
      snapshot.credential === login.token &&
      snapshot.deviceId === login.deviceId &&
      matchesDeviceAccount(signedInIdentity(snapshot), login),
  );

export const readManagerAccount = async (login: ScopedDeviceLogin, signal?: AbortSignal) => {
  const path = (route: string) => accountScopedPath(route, scopedAccountId(login));
  const [account, projects] = await Promise.all([
    managerRequest(login.managerOrigin, path("/v1/account"), login.token, undefined, signal).then((data) =>
      accountSchema.parse(data),
    ),
    managerRequest(login.managerOrigin, path("/v1/workbenches"), login.token, undefined, signal).then((data) =>
      managerWorkbenchesSchema.parse(data),
    ),
  ]);
  const deletions =
    account.projectDeletion !== undefined
      ? await managerRequest(login.managerOrigin, path("/v1/project-deletions"), login.token, undefined, signal)
          .then((data) => deletionsSchema.parse(data))
          .catch((error) => {
            if (signal?.aborted || (error instanceof ManagerRequestDenied && [401, 403].includes(error.status)))
              throw error;
            apiLogger.warn({ event: "account.cloud_deletions.unavailable" }, "Cloud deletion status will load later");
            return undefined;
          })
      : [];
  return {
    managerOrigin: login.managerOrigin,
    accountId: login.accountId,
    ...(login.userId && { userId: login.userId }),
    deviceId: login.deviceId,
    credential: login.token,
    ids: projects.map((row) => row.workbenchId),
    ...(projects.some(({ movedFrom }) => movedFrom) && {
      movedFrom: Object.fromEntries(
        projects.flatMap(({ workbenchId, movedFrom }) => (movedFrom ? [[workbenchId, movedFrom]] : [])),
      ),
    }),
    ...(login.userId && {
      grantIds: Object.fromEntries(
        projects.flatMap(({ workbenchId, grantId }) => (grantId ? [[workbenchId, grantId]] : [])),
      ),
    }),
    ...account,
    projectDeletion: account.projectDeletion ?? false,
    deletions,
  };
};
