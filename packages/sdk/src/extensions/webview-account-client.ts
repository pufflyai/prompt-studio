import type {
  ExtensionAccountApi,
  WebviewAccountQuery,
  WebviewAccountQueryValue,
} from "pst-api-contracts/extension-kernel";
import { verifyAccountLogin } from "../internal/account-login";
import type { GuestHost } from "./guest-host";
import { getWebviewServiceQueries, type WebviewServiceQuery } from "./webview-service-query";

/**
 * Same methods as `ctx.account`. Reads need the `account.read` capability and changes need
 * `account.manage`. Methods without a project id use the webview's project.
 */
export interface WebviewAccountClient extends Omit<ExtensionAccountApi, "workspaceSession" | "workspaceRequest"> {
  query<Definition extends WebviewAccountQuery>(
    source: Definition,
  ): WebviewServiceQuery<WebviewAccountQueryValue<Definition>>;
}

export const createWebviewAccountClient = (host: GuestHost) =>
  ({
    projectPrivacy: {
      status: (projectId) =>
        host.call("account.read", { op: "projectPrivacyStatus", ...(projectId ? { projectId } : {}) }),
      delete: (projectId) =>
        host.call("account.manage", { op: "deleteProjectPrivateData", ...(projectId ? { projectId } : {}) }),
    },
    query: (source) => getWebviewServiceQueries(host, "account").query(source),
    status: () => host.call("account.read", { op: "status" }),
    deployment: () => host.call("account.read", { op: "deployment" }),
    selectDeployment: (selection) => host.call("account.manage", { op: "selectDeployment", selection }),
    readTeamMembership: (request, expected) =>
      host.call("account.read", { op: "readTeamMembership", request, expected }),
    writeTeamMembership: (request, expected) =>
      host.call("account.manage", { op: "writeTeamMembership", request, expected }),
    loginStatus: (id) => host.call("account.read", { op: "loginStatus", id }),
    devices: () => host.call("account.read", { op: "devices" }),
    projectSyncStatus: (projectId) =>
      host.call("account.read", { op: "projectSyncStatus", ...(projectId ? { projectId } : {}) }),
    retryProjectSyncSource: (sourceId, projectId) =>
      host.call("account.manage", { op: "retryProjectSyncSource", sourceId, ...(projectId ? { projectId } : {}) }),
    login: async (managerOrigin, provider) => {
      const attempt = await host.call("account.manage", { op: "login", managerOrigin, provider });
      return verifyAccountLogin(attempt, provider, (id) => host.call("account.manage", { op: "cancelLogin", id }));
    },
    cancelLogin: (id) => host.call("account.manage", { op: "cancelLogin", id }),
    createTeam: (name, expected, options) =>
      host.call("account.manage", { op: "createTeam", name, expected, ...(options ? { options } : {}) }),
    logout: () => host.call("account.manage", { op: "logout" }),
    renameDevice: (id, name) => host.call("account.manage", { op: "renameDevice", id, name }),
    removeDevice: (id) => host.call("account.manage", { op: "removeDevice", id }),
    syncProject: (projectId) => host.call("account.manage", { op: "syncProject", ...(projectId ? { projectId } : {}) }),
    moveProject: ({ teamAccountId }, projectId) =>
      host.call("account.manage", {
        op: "moveProject",
        ...(teamAccountId === undefined ? {} : { teamAccountId }),
        ...(projectId ? { projectId } : {}),
      }),
    stopProjectSync: (projectId) =>
      host.call("account.manage", { op: "stopProjectSync", ...(projectId ? { projectId } : {}) }),
    resolveReturnedChanges: (action, projectId) =>
      host.call("account.manage", { op: "resolveReturnedChanges", action, ...(projectId ? { projectId } : {}) }),
  }) satisfies WebviewAccountClient;
