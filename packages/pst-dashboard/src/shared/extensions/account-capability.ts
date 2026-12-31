import type { PstdioClient } from "@pstdio/sdk/client";
import type { ExtensionAccountApi } from "pst-api-contracts/extension-kernel";
import i18n from "@/i18n";
import { getApiClient } from "@/lib/api";

const confirmDeletePrivateData = () =>
  typeof globalThis.confirm === "function" &&
  globalThis.confirm(i18n.t("confirmDeletePrivateData", { ns: "projects" }));

// Webview account calls use the runtime's account routes, the same owner as `ctx.account`.
export const createAccountAdapter = (
  projectId: string | undefined,
  client: Pick<PstdioClient, "account"> = getApiClient(),
  confirm = confirmDeletePrivateData,
) => {
  const requiredProject = (id = projectId) => {
    if (!projectId) throw new Error("This Cloud operation requires a project.");
    return id ?? projectId;
  };
  return {
    projectPrivacy: {
      status: async (id = projectId) => {
        if (id !== projectId) throw new Error("A webview can read private-data status only for its own project.");
        return client.account.projectPrivacy.status(requiredProject(id));
      },
      delete: async (id = projectId) => {
        if (id !== projectId) throw new Error("A webview can request private-data deletion only for its own project.");
        const owner = requiredProject(id);
        if (!confirm()) throw new DOMException("Private-data deletion was canceled.", "AbortError");
        await client.account.projectPrivacy.delete(owner);
      },
    },
    createTeam: (name, expected, options) => client.account.createTeam(name, expected, options),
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
    moveProject: (to, id = projectId) => client.account.moveProject(requiredProject(id), to),
    stopProjectSync: async (id = projectId) => {
      await client.account.stopProjectSync(requiredProject(id));
    },
    resolveReturnedChanges: async (action, id = projectId) => {
      await client.account.resolveReturnedChanges(requiredProject(id), action);
    },
  } satisfies Omit<ExtensionAccountApi, "workspaceSession" | "workspaceRequest">;
};
