import { AccountRequestError } from "./account-errors";
import { readDeviceLogin } from "./native-device-read";
import type { createNativeManagerCall } from "./native-manager-call";
import { createNativeProjectSyncReader } from "./native-project-sync-read";
import type { DeviceLogin } from "./native-store";

export const createNativeAccountReader = (
  store: Parameters<typeof readDeviceLogin>[0],
  environment: Parameters<typeof readDeviceLogin>[1],
) => {
  const readLogin = (deviceId?: string) => readDeviceLogin(store, environment, deviceId);
  const current = async () => {
    const login = await readLogin();
    if (!login) throw new AccountRequestError("Log in first with pst login");
    return login;
  };
  return { readLogin, current };
};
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

export const createPublisherIdentity =
  (current: () => Promise<DeviceLogin>, call: ReturnType<typeof createNativeManagerCall>) =>
  async (signal?: AbortSignal) => {
    const login = await current();
    const result = await call("/v1/publisher-identity", {}, login.token, signal, login);
    const latest = await current();
    if (
      latest.token !== login.token ||
      latest.accountId !== login.accountId ||
      latest.managerOrigin !== login.managerOrigin
    )
      throw new AccountRequestError("Account changed while preparing publisher identity");
    return result;
  };
