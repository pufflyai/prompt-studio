import type { ExtensionAccountApi } from "pst-api-contracts/extension-kernel";
import { createReadBoundary } from "pst-extensions";
import { AccountRequestError, accountUnavailableMessage } from "../../../services/account/native-account";
import type { ExtensionsRouteDeps } from "../deps";

// Account service failures can name private service details. Like the account routes,
// only messages written for people reach the extension.
const safe = async <T>(request: () => Promise<T>) => {
  try {
    return await request();
  } catch (error) {
    throw error instanceof AccountRequestError ? error : new AccountRequestError(accountUnavailableMessage);
  }
};

export const createAccountApi = (
  account: ExtensionsRouteDeps["accountService"],
  projectId: string,
  signal?: AbortSignal,
  owner = false,
) => {
  const read = createReadBoundary(signal);
  return {
    projectPrivacy: {
      status: (id = projectId) => read(() => safe(() => account.privateData.status(id, owner && id === projectId))),
    },
    createTeam: (name, expected, options) => safe(() => account.createTeam(name, expected, options)),
    readTeamMembership: (request, expected) =>
      read(() => safe(() => account.readTeamMembership(request, expected, signal))),
    writeTeamMembership: (request, expected) => safe(() => account.writeTeamMembership(request, expected)),
    status: () => read(() => safe(() => account.status())),
    deployment: () => read(() => safe(() => account.deployment.status())),
    selectDeployment: (selection) => safe(() => account.deployment.select(selection, signal)),
    workspaceSession: () => read(() => safe(() => account.workspaceSession())),
    workspaceRequest: (request) => safe(() => account.workspaceRequest(request, signal)),
    login: (managerOrigin, provider) => safe(() => account.login(managerOrigin, provider)),
    loginStatus: async (id) => account.loginStatus(id).status,
    cancelLogin: async (id) => (await safe(() => account.cancelLogin(id))).status,
    logout: async () => ({ removed: (await safe(() => account.logout())).removed }),
    devices: () => read(() => safe(() => account.devices(signal))),
    renameDevice: async (id, name) => {
      await safe(() => account.renameDevice(id, name));
    },
    removeDevice: async (id) => {
      await safe(() => account.removeDevice(id));
    },
    retryProjectSyncSource: async (sourceId, id = projectId) => {
      await safe(() => account.retryProjectSync(id, sourceId));
    },
    projectSyncStatus: (id = projectId) => read(() => safe(() => account.projectSyncStatus(id, signal))),
    syncProject: async (id = projectId) => {
      await safe(() => account.syncProject(id));
    },
    moveProject: ({ teamAccountId }, id = projectId) => safe(() => account.moveProject(id, teamAccountId)),
    stopProjectSync: async (id = projectId) => {
      await safe(() => account.stopProjectSync(id));
    },
    resolveReturnedChanges: async (action, id = projectId) => {
      await safe(() => account.resolveReturnedChanges(id, action));
    },
  } satisfies ExtensionAccountApi;
};
