import type { WebviewAccountManageParams, WebviewAccountReadParams } from "pst-api-contracts/extension-kernel";
import type { ExtensionWebviewHostAdapters } from "./extension-webview-host-adapters";
import { WebviewHostCapabilityError } from "./webview-capability-params";

type AccountAdapter = NonNullable<ExtensionWebviewHostAdapters["account"]>;

// One bridge method per permission. The operation names the `ctx.account` method to run.
const runAccountOperation = (
  account: AccountAdapter,
  request: WebviewAccountReadParams | WebviewAccountManageParams,
) => {
  switch (request.op) {
    case "projectPrivacyStatus":
      if (!account.projectPrivacy) throw new Error("Project privacy controls are unavailable.");
      return account.projectPrivacy.status(request.projectId);
    case "deleteProjectPrivateData":
      if (!account.projectPrivacy?.delete) throw new Error("Project privacy controls are unavailable.");
      return account.projectPrivacy.delete(request.projectId);
    case "status":
      return account.status();
    case "deployment":
      return account.deployment();
    case "selectDeployment":
      return account.selectDeployment(request.selection);
    case "loginStatus":
      return account.loginStatus(request.id);
    case "readTeamMembership":
      return account.readTeamMembership(request.request, request.expected);
    case "writeTeamMembership":
      return account.writeTeamMembership(request.request, request.expected);
    case "devices":
      return account.devices();
    case "projectSyncStatus":
      return account.projectSyncStatus(request.projectId);
    case "login":
      return account.login(request.managerOrigin, request.provider);
    case "cancelLogin":
      return account.cancelLogin(request.id);
    case "createTeam":
      return account.createTeam(request.name, request.expected, request.options);
    case "logout":
      return account.logout();
    case "renameDevice":
      return account.renameDevice(request.id, request.name);
    case "removeDevice":
      return account.removeDevice(request.id);
    case "syncProject":
      return account.syncProject(request.projectId);
    case "moveProject":
      return account.moveProject({ teamAccountId: request.teamAccountId }, request.projectId);
    case "retryProjectSyncSource":
      return account.retryProjectSyncSource(request.sourceId, request.projectId);
    case "stopProjectSync":
      return account.stopProjectSync(request.projectId);
    case "resolveReturnedChanges":
      return account.resolveReturnedChanges(request.action, request.projectId);
  }
};

export const createAccountCapability = (account: AccountAdapter | undefined) =>
  account &&
  ((request: WebviewAccountReadParams | WebviewAccountManageParams) => runAccountOperation(account, request));

export const createAccountReadCapability = (
  legacy: ReturnType<typeof createAccountCapability>,
  queries: ExtensionWebviewHostAdapters["accountQueries"],
) => {
  if (!legacy && !queries) return;
  return (request: WebviewAccountReadParams) => {
    if (request.op === "query") {
      if (!queries)
        throw new WebviewHostCapabilityError("unsupported", "Retained account queries are unavailable.", {
          capability: "account.read",
        });
      return queries.request(request.query);
    }
    if (!legacy)
      throw new WebviewHostCapabilityError("unsupported", "Legacy account operations are unavailable.", {
        capability: "account.read",
      });
    return legacy(request);
  };
};
