import { AccountRequestError } from "./account-errors";
import { createNativeProjectSyncReader } from "./native-project-sync-read";

type ProjectInput = Parameters<typeof createNativeProjectSyncReader>[0];
export const createNativeProjectReaders = (input: {
  login: ProjectInput["login"];
  exists: ProjectInput["exists"];
  read: ProjectInput["read"];
  away: ProjectInput["away"];
}) => ({
  projectSyncStatus: createNativeProjectSyncReader({
    ...input,
    changed: () => new AccountRequestError("The account changed before the project sync read completed"),
    unknown: () => new AccountRequestError("Unknown project"),
  }),
});
