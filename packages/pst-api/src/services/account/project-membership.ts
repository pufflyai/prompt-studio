import type { AccountStatus } from "pst-api-contracts";
import { accountScopedPath, identitySchema, type TeamAccount } from "pst-sync-contracts";
import type { RouteDeps } from "../../features/deps";
import { apiLogger } from "../../lib/logger";
import { AccountRequestError } from "./account-errors";
import { cloudMembershipUnverified } from "./account-status";
import { createLocalProjectStore } from "./local-project-store";
import type { createNativeManagerCall } from "./native-manager-call";
import { type DeviceLogin, type ScopedDeviceLogin, scopedAccountId, signedInIdentity } from "./native-store";
import { serializeNativeWrite } from "./private-file";
import type { createProjectCloudCatalog } from "./project-cloud-catalog";
import type { createProjectCopyStore } from "./project-copy-store";
import { createProjectMover } from "./project-place";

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
  );
};

export const createProjectMembership = (input: {
  file: string;
  environment: RouteDeps["environmentService"];
  projects: Pick<RouteDeps["projectService"], "get">;
  copies: ReturnType<typeof createProjectCopyStore>;
  catalog: Pick<ReturnType<typeof createProjectCloudCatalog>, "catalogProjects" | "changeMembership">;
  current: () => Promise<DeviceLogin>;
  status: () => Promise<AccountStatus>;
  sealPrivateData: (projectId: string) => Promise<void>;
  call: ReturnType<typeof createNativeManagerCall>;
  teams: (login: DeviceLogin) => Promise<TeamAccount[]>;
  signal: AbortSignal;
  refresh: () => Promise<void>;
}) => {
  const store = createLocalProjectStore(input.file);
  const move = createProjectMover(input);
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
        await input.sealPrivateData(id);
        // An enrollment may succeed even when the response never reaches this device.
        await forgetLocalProject(id);
        return input.catalog.changeMembership(id);
      }),
    /** Without an account it syncs to the person's own devices. */
    moveProject: (id: string, accountId?: string) =>
      withProjectMembership(id, async () => {
        if (!(await input.projects.get(id))) throw new AccountRequestError("Unknown project");
        await input.current();
        await input.sealPrivateData(id);
        // A move may start even when its response never reaches this device.
        await forgetLocalProject(id);
        const result = await move(id, accountId);
        await input.refresh();
        return result;
      }),
    stopProjectSync: (id: string) => withProjectMembership(id, () => input.catalog.changeMembership(id, true)),
  };
};
