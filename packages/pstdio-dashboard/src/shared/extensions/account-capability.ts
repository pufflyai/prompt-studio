import type { PstdioClient } from "@pstdio/sdk/client";
import type { ExtensionAccountApi } from "pstdio-api-contracts/extension-kernel";
import { getApiClient } from "@/lib/api";

// Webview account calls use the runtime's account routes, the same owner as `ctx.account`.
export const createAccountAdapter = (
  projectId: string | undefined,
  client: Pick<PstdioClient, "account"> = getApiClient(),
) => {
  const requiredProject = (id = projectId) => {
    if (!projectId) throw new Error("This Cloud operation requires a project.");
    return id ?? projectId;
  };
  return {
    createTeam: (name, expected) => client.account.createTeam(name, expected),
    readTeamMembership: (request, expected) => client.account.readTeamMembership(request, expected),
    writeTeamMembership: (request, expected) => client.account.writeTeamMembership(request, expected),
    status: () => client.account.status(),
    deployment: () => client.account.deployment(),
    selectDeployment: (selection) => client.account.selectDeployment(selection),
    login: (managerOrigin, provider) => client.account.login(managerOrigin, provider),
    loginStatus: async (id) => (await client.account.loginStatus(id)).status,
    cancelLogin: async (id) => (await client.account.cancelLogin(id)).status,
    logout: async () => ({ removed: (await client.account.logout()).removed }),
    devices: () => client.account.devices(),
    renameDevice: async (id, name) => {
      await client.account.renameDevice(id, name);
    },
    removeDevice: async (id) => {
      await client.account.removeDevice(id);
    },
    projectSyncStatus: (id = projectId) => client.account.projectSyncStatus(requiredProject(id)),
    retryProjectSyncSource: async (sourceId, id = projectId) => {
      await client.account.retryProjectSyncSource(requiredProject(id), sourceId);
    },
    syncProject: async (id = projectId) => {
      await client.account.syncProject(requiredProject(id));
    },
    stopProjectSync: async (id = projectId) => {
      await client.account.stopProjectSync(requiredProject(id));
    },
    resolveReturnedChanges: async (action, id = projectId) => {
      await client.account.resolveReturnedChanges(requiredProject(id), action);
    },
  } satisfies Omit<ExtensionAccountApi, "workspaceSession" | "workspaceRequest">;
};
