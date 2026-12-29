import type { AccountStatus } from "pst-api-contracts";
import { accountScopedPath, identitySchema, type TeamAccount } from "pst-sync-contracts";
import type { RouteDeps } from "../../features/deps";
import { apiLogger } from "../../lib/logger";
import { AccountRequestError } from "./account-errors";
import { cloudMembershipUnverified } from "./account-status";
import { createLocalProjectStore } from "./local-project-store";
import { ManagerRequestDenied } from "./manager-client";
import { type DeviceReadIdentity, matchesDeviceAccount } from "./native-device-read";
import type { createNativeManagerCall } from "./native-manager-call";
import { type DeviceLogin, type ScopedDeviceLogin, scopedAccountId, signedInIdentity } from "./native-store";
import { serializeNativeWrite } from "./private-file";
import type { createProjectCloudCatalog } from "./project-cloud-catalog";
import type { createProjectCopyStore } from "./project-copy-store";
import { createProjectMover } from "./project-place";
import type { createProjectPrivateData } from "./project-private-data";
import { createTeamClaimStore } from "./team-claim-store";

export const writeProjectMembership = (
  call: ReturnType<typeof createNativeManagerCall>,
  login: ScopedDeviceLogin,
  id: string,
  remove: boolean,
) => {
  const path = `/v1/workbenches/${encodeURIComponent(identitySchema.parse(id))}`;
  return call(
    accountScopedPath(path + (remove ? "/remove" : ""), scopedAccountId(login)),
    login.userId && !remove ? { grantSelf: true } : {},
    login.token,
    undefined,
    signedInIdentity(login),
    Boolean(login.userId),
  ).catch((error) => {
    if (!remove || !(error instanceof ManagerRequestDenied) || error.status !== 409) throw error;
    throw new AccountRequestError("This project is still moving to another place. Try again when it is there");
  });
};

export const createProjectMembership = (input: {
  file: string;
  environment: RouteDeps["environmentService"];
  projects: Pick<RouteDeps["projectService"], "get">;
  copies: ReturnType<typeof createProjectCopyStore>;
  catalog: Pick<ReturnType<typeof createProjectCloudCatalog>, "catalogProjects" | "changeMembership">;
  current: () => Promise<DeviceLogin>;
  status: () => Promise<AccountStatus>;
  privateData: Pick<ReturnType<typeof createProjectPrivateData>, "seal" | "unseal">;
  call: ReturnType<typeof createNativeManagerCall>;
  teams: (login: DeviceLogin) => Promise<TeamAccount[]>;
  signal: AbortSignal;
  refresh: () => Promise<void>;
}) => {
  const store = createLocalProjectStore(input.file);
  const environmentId = async () => (await input.environment.get()).environmentId;
  const localProjectIds = async () => {
    const deviceId = await environmentId();
    try {
      const [ids, announced] = await Promise.all([store.list(deviceId), input.copies.announcedProjectIds(deviceId)]);
      return ids.filter((id) => !announced.has(id));
    } catch (error) {
      apiLogger.warn({ error }, "Could not verify local project ownership");
      return [];
    }
  };
  const registerLocalProject = async (id: string) => {
    try {
      await store.register(await environmentId(), id);
    } catch (error) {
      apiLogger.warn({ error, projectId: id }, "Could not record local project ownership");
    }
  };
  const forgetLocalProject = async (id: string) => store.remove(await environmentId(), new Set([id]));
  const prepareForCloud = async (id: string) => {
    const wasLocal = (await store.list(await environmentId())).includes(id);
    const sealed = await input.privateData.seal(id);
    // Cloud may take the project even when its response never reaches this device.
    await forgetLocalProject(id);
    return async () => {
      if (sealed) await input.privateData.unseal(id);
      if (wasLocal) await registerLocalProject(id);
    };
  };
  const claims = createTeamClaimStore(input.file);
  // This choice replaces an earlier one for a team, also when that team's answer never arrived.
  const changeMembership = async (id: string, remove?: boolean) => {
    const result = await input.catalog.changeMembership(id, remove);
    await claims.withdraw(id);
    return result;
  };
  const move = createProjectMover({
    ...input,
    claims,
    prepare: prepareForCloud,
  });
  const withProjectMembership = <T>(id: string, task: () => Promise<T>) =>
    serializeNativeWrite(`${input.file}:membership:${id}`, task);
  return {
    localProjectIds,
    registerLocalProject,
    forgetLocalProject,
    withProjectMembership,
    async catalogProjects(...args: Parameters<typeof input.catalog.catalogProjects>) {
      const result = await input.catalog.catalogProjects(...args);
      if (args[0] !== undefined) return result;
      const status = await input.status();
      const teamProjectIds = Object.keys({ ...status.teamProjectOwners, ...status.teamProjects });
      const unverified = cloudMembershipUnverified(status);
      return {
        ...result,
        ...(teamProjectIds.length > 0 && { teamProjectIds }),
        ...(unverified && { membershipKnown: false, localProjectIds: await localProjectIds() }),
      };
    },
    syncProject: (id: string) =>
      withProjectMembership(id, async () => {
        if (!(await input.projects.get(id))) throw new AccountRequestError("Unknown project");
        await input.current();
        await prepareForCloud(id);
        return changeMembership(id);
      }),
    /** Without an account it syncs to the person's own devices. */
    moveProject: (id: string, accountId?: string, expected?: DeviceReadIdentity) =>
      withProjectMembership(id, async () => {
        if (expected && !matchesDeviceAccount(await input.current(), expected))
          throw new AccountRequestError("The signed-in account changed");
        if (!(await input.projects.get(id))) throw new AccountRequestError("Unknown project");
        const result = await move(id, accountId);
        await input.refresh();
        return result;
      }),
    stopProjectSync: (id: string) => withProjectMembership(id, () => changeMembership(id, true)),
  };
};
