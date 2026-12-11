import type { AccountStatus } from "pstdio-api-contracts";
import type { RouteDeps } from "../../features/deps";
import { apiLogger } from "../../lib/logger";
import { AccountRequestError } from "./account-errors";
import { cloudMembershipUnverified } from "./account-status";
import { createLocalProjectStore } from "./local-project-store";
import type { DeviceLogin } from "./native-store";
import type { createNativeTeams } from "./native-teams";
import { serializeNativeWrite } from "./private-file";
import type { createProjectCloudCatalog } from "./project-cloud-catalog";
import type { createProjectCopyStore } from "./project-copy-store";

export const createProjectMembership = (input: {
  file: string;
  environment: RouteDeps["environmentService"];
  projects: Pick<RouteDeps["projectService"], "get">;
  copies: ReturnType<typeof createProjectCopyStore>;
  catalog: Pick<ReturnType<typeof createProjectCloudCatalog>, "catalogProjects">;
  current: () => Promise<DeviceLogin>;
  status: () => Promise<AccountStatus>;
  teams: Pick<ReturnType<typeof createNativeTeams>, "changeMembership" | "sealPrivateData">;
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
        await input.teams.sealPrivateData(id);
        // An enrollment may succeed even when the response never reaches this device.
        await forgetLocalProject(id);
        return input.teams.changeMembership(id);
      }),
    stopProjectSync: (id: string) => withProjectMembership(id, () => input.teams.changeMembership(id, true)),
  };
};
