import { AccountRequestError } from "./account-errors";
import { createNativeProjectSyncReader } from "./native-project-sync-read";
import type { createProjectCloudCatalog } from "./project-cloud-catalog";

type ProjectInput = Parameters<typeof createNativeProjectSyncReader>[0];
export const createNativeProjectReaders = (input: {
  login: { active: ProjectInput["login"]; paused: ProjectInput["login"] };
  catalog: Pick<ReturnType<typeof createProjectCloudCatalog>, "pausedProjectStatus" | "fenceLocalStatus">;
  exists: ProjectInput["exists"];
  read: ProjectInput["read"];
  away: ProjectInput["away"];
}) => ({
  projectSyncStatus: createNativeProjectSyncReader({
    ...input,
    login: input.login.active,
    read: async (id, login) => {
      const retained = !login && (await input.login.paused());
      return retained
        ? input.catalog.pausedProjectStatus(id, retained)
        : input.catalog.fenceLocalStatus(id, login, () => input.read(id, login));
    },
    changed: () => new AccountRequestError("The account changed before the project sync read completed"),
    unknown: () => new AccountRequestError("Unknown project"),
  }),
});
