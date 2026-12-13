import type { PstdioClient } from "@pstdio/sdk/client";
import type { ExtensionAccountApi } from "pstdio-api-contracts/extension-kernel";
import i18n from "@/i18n";
import { getApiClient } from "@/lib/api";

const confirmDeletePrivateData = () =>
  typeof globalThis.confirm === "function" &&
  globalThis.confirm(i18n.t("confirmDeletePrivateData", { ns: "projects" }));

export const createAccountAdapter = (
  projectId: string,
  client: Pick<PstdioClient, "account"> = getApiClient(),
  confirm = confirmDeletePrivateData,
) =>
  ({
    projectPrivacy: {
      status: async (id = projectId) => {
        if (id !== projectId) throw new Error("A webview can read private-data status only for its own project.");
        return client.account.projectPrivacy.status(id);
      },
      delete: async (id = projectId) => {
        if (id !== projectId) throw new Error("A webview can request private-data deletion only for its own project.");
        if (!confirm()) throw new DOMException("Private-data deletion was canceled.", "AbortError");
        await client.account.projectPrivacy.delete(id);
      },
    },
    createTeam: (name, expected) => client.account.createTeam(name, expected),
    readTeamMembership: (request, expected) => client.account.readTeamMembership(request, expected),
    writeTeamMembership: (request, expected) => client.account.writeTeamMembership(request, expected),
    status: () => client.account.status(),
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
    projectSyncStatus: (id = projectId) => client.account.projectSyncStatus(id),
    retryProjectSyncSource: async (sourceId, id = projectId) => {
      await client.account.retryProjectSyncSource(id, sourceId);
    },
    syncProject: async (id = projectId) => {
      await client.account.syncProject(id);
    },
    stopProjectSync: async (id = projectId) => {
      await client.account.stopProjectSync(id);
    },
    resolveReturnedChanges: async (action, id = projectId) => {
      await client.account.resolveReturnedChanges(id, action);
    },
  }) satisfies ExtensionAccountApi;
