import { dirname, join } from "node:path";
import type { AccountSignInProvider, AccountStatus, ProjectReturnAction, ProjectSyncStatus } from "pst-api-contracts";
import type { RouteDeps } from "../../features/deps";
import { apiLogger } from "../../lib/logger";
import type { ProjectSyncRetry } from "../relay/project-sync-retry";
import type { RelayWorkbench } from "../relay/runtime";
import { AccountRequestError } from "./account-errors";
import { createAccountRefresh, createAccountWatch } from "./account-refresh";
import { readAccountStatus } from "./account-status";
import { createCloudDeploymentSettings } from "./cloud-deployment-settings";
import { createDeviceIdentity } from "./device-identity";
import { createManagedProjectCopies } from "./managed-project-copies";
import { readSignInProviders } from "./manager-client";
import { createMissingProjectRecovery } from "./missing-project-recovery";
import { type CloudReturn, createNativeCloudReturn } from "./native-cloud-return";
import { createNativeCloudState } from "./native-cloud-state";
import { finalizeDeviceLogin } from "./native-device-read";
import { createNativeLoginRequests } from "./native-login-requests";
import { createNativeLogout } from "./native-logout";
import { createNativeManagerCall } from "./native-manager-call";
import { createNativePresence } from "./native-presence";
import { connectionSyncStatus } from "./native-project-sync-read";
import { createNativeStore, type DeviceLogin } from "./native-store";
import { createNativeTeamMembership } from "./native-team-membership";
import { createNativeTeams } from "./native-teams";
import { createNativeWorkspaceRequests, workspaceSession } from "./native-workspaces";
import { admitPrivateProjects } from "./private-project-admission";
import { createProjectCloudCatalog } from "./project-cloud-catalog";
import { createProjectCopyStore } from "./project-copy-store";
import { createProjectMembership } from "./project-membership";
import { createProjectParticipant, createSessionApprovalCheck } from "./project-participant";
import { createProjectPrivateData } from "./project-private-data";
import { canPublishProjectExtensions } from "./project-publication-access";
import { initialProjectSyncStatus, recoveringProjectSyncStatus } from "./project-sync-readiness";
import { createTeamSyncAdmission } from "./team-sync-admission";

export { AccountRequestError, accountUnavailableMessage } from "./account-errors";

import {
  type ContinueProjectSync,
  createAccountPoller,
  createDeviceCommandSender,
  createNativeDeviceActions,
  createSyncContinuation,
  retryFailedProjectSync,
  retryProjectSync,
  type SendDeviceCommand,
} from "./native-account-commands";
import { createNativeAccountReader, createNativeProjectReaders } from "./native-account-readers";
import { createNativeManagedExtensions } from "./native-managed-extensions";

const RETRY_MS = 60_000;
const readNativeStatus = async (input: {
  environment: RouteDeps["environmentService"];
  readLogin: (deviceId?: string) => Promise<DeviceLogin | null>;
  logins: Pick<ReturnType<typeof createNativeLoginRequests>, "attempt">;
  store: ReturnType<typeof createNativeStore>;
  cloud: ReturnType<typeof createNativeCloudState>;
  catalog: Pick<ReturnType<typeof createProjectCloudCatalog>, "knownProjectIds">;
  copies: ReturnType<typeof createProjectCopyStore>;
}) => {
  const { environment, readLogin, logins, store, cloud, catalog } = input;
  const { environmentId } = await environment.get();
  const login = await readLogin(environmentId);
  const status = await readAccountStatus(
    store,
    login,
    cloud.personal(),
    environmentId,
    catalog.knownProjectIds,
    cloud.online(),
  );
  const loginAttempt = logins.attempt();
  const bindings = await input.copies.teamProjects();
  const result: AccountStatus = {
    ...status,
    ...cloud.teamStatus(login),
    ...(bindings.length > 0 && {
      teamProjectOwners: Object.fromEntries(bindings.map(({ projectId, accountId }) => [projectId, accountId])),
    }),
    ...(loginAttempt && { loginAttempt }),
  };
  return result;
};

const createPublisherIdentity =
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

interface NativeAccountInput {
  file: string;
  environment: RouteDeps["environmentService"];
  projects: Pick<RouteDeps["projectService"], "get">;
  workspaceRoots?: () => Promise<string[]>;
}

const bindPrivateProjectFiles = (input: NativeAccountInput, localProjectIds: () => Promise<string[]>) =>
  createProjectPrivateData({
    accountFile: input.file,
    deviceId: async () => (await input.environment.get()).environmentId,
    isLocal: async (id) => Boolean(await input.projects.get(id)) && (await localProjectIds()).includes(id),
    workspaceRoots: input.workspaceRoots,
  });

const nativeTeamActions = (
  teams: ReturnType<typeof createNativeTeams>,
  membership: ReturnType<typeof createNativeTeamMembership>,
  managed: ReturnType<typeof createNativeManagedExtensions>,
) => ({
  listTeams: teams.list,
  createTeam: teams.create,
  readTeamMembership: membership.read,
  writeTeamMembership: membership.write,
  readManagedProjectPolicy: managed.projectPolicy,
  readCachedManagedProjectPolicy: managed.cachedProjectPolicy,
  downloadManagedPackage: managed.download,
  isExtensionManaged: managed.required,
  connectManagedPackageSource: managed.connect,
  prepareTeamProject: teams.prepareProject,
});

const resolveEnrollmentProvider = async (origin: string, provider: AccountSignInProvider) => {
  // Pre-discovery managers reject additional enrollment fields. They only support Google.
  const { providers, legacy } = await readSignInProviders(origin);
  if (providers.includes(provider)) return legacy ? undefined : provider;
  const name = { google: "Google", github: "GitHub", microsoft: "Microsoft" }[provider];
  throw new AccountRequestError(`This Cloud service has not enabled ${name} sign-in.`);
};

const createLoginState = (
  input: NativeAccountInput,
  store: ReturnType<typeof createNativeStore>,
  refresh: () => Promise<void>,
) => {
  const presence = createNativePresence({
    denied: async (login) => {
      await store.reject(login.token, login);
      await refresh();
    },
  });
  const changes = createAccountWatch();
  const logins = createNativeLoginRequests(
    (...args) => finalizeDeviceLogin({ store, environment: input.environment, refresh }, ...args),
    changes.notify,
    resolveEnrollmentProvider,
  );
  return { presence, changes, logins };
};

export const createNativeAccount = (input: NativeAccountInput) => {
  const store = createNativeStore(input.file);
  const copies = createProjectCopyStore(input.file);
  const { presence, changes, logins } = createLoginState(input, store, () => refresh());
  const cloud = createNativeCloudState();
  const { projectsFor } = cloud;
  const privateData = bindPrivateProjectFiles(input, () => projectMembership.localProjectIds());
  let update: (connections: RelayWorkbench[]) => Promise<void> = async () => {};
  let continueSync: ContinueProjectSync | undefined;
  let retryProject: ProjectSyncRetry = async () => {};
  const away = createNativeCloudReturn();
  const admitTeams = createTeamSyncAdmission(copies, away);
  const commands = createDeviceCommandSender();
  const missing = createMissingProjectRecovery({
    exists: async (id) => Boolean(await input.projects.get(id)),
    recovered: () => {
      if (!closed) void refreshes.changed();
    },
  });
  // Until the relay runtime starts, no sync owner has downloaded anything in this run.
  let projectStatus: (projectId: string) => Promise<ProjectSyncStatus> = initialProjectSyncStatus;
  const poller = createAccountPoller(() => void refresh(), RETRY_MS);
  let closed = false;
  const shutdown = new AbortController();

  // A login saved by another database in the same folder belongs to another device.
  const { readLogin, current } = createNativeAccountReader(store, input.environment);
  const call = createNativeManagerCall({
    current,
    shutdown: shutdown.signal,
    reject: store.reject,
    refresh: () => refresh(),
    changed: () => new AccountRequestError("The account changed before the device read completed"),
    removed: () => new AccountRequestError("This device was removed from your account. Log in again with pst login"),
  });
  const projectParticipant = createProjectParticipant({ copies, readLogin, call });
  const managed = createNativeManagedExtensions({
    file: input.file,
    current,
    readLogin,
    copies,
    call,
    signal: shutdown.signal,
    refresh: () => refresh(),
    retryProject: (projectId) => retryProject(projectId),
  });

  const readProjectStatus = (id: string, login: DeviceLogin | null) =>
    connectionSyncStatus(id, login, projectsFor, projectStatus, missing);
  const teams = createNativeTeams({
    sealPrivateData: privateData.seal,
    current,
    call,
    copies,
    refresh: () => refresh(),
    personalProjects: (login) => catalog.knownProjectIds(login),
    project: input.projects.get,
  });
  const catalog = createProjectCloudCatalog({
    accountFile: input.file,
    projectLogin: teams.owner,
    login: readLogin,
    cloud: cloud.snapshot,
    membershipRemoved: cloud.membershipRemoved,
    projects: input.projects,
    online: cloud.online,
    syncStatus: async (id) => {
      const status = await projectStatus(id);
      return missing.recovering(id) ? recoveringProjectSyncStatus(status) : status;
    },
    returnedUploadState: away.removalState,
    call,
    refresh: () => refresh(),
    retry: (id, requireCurrent) => retryFailedProjectSync(id, retryProject, requireCurrent),
    withdraw: (id) => missing.withdraw(id).then(() => refreshes.changed()),
    changed: changes.notify,
  });

  // Syncs every cloud project of the account that exists here, then recovers the missing ones.
  // One that cannot be recovered yet is tried again on the next refresh.
  const publish = async (login: DeviceLogin | null, recoverMissing = true) => {
    void presence.update(login);
    const { local, absent } = await cloud.connections({
      login,
      catalog,
      accept: teams.acceptDiscovery,
      exists: input.projects.get,
      recovering: missing.recovering,
    });
    await admitTeams(login, await admitPrivateProjects(local, privateData.seal), projectsFor(login), update);
    if (recoverMissing) missing.recover(await admitPrivateProjects(absent, privateData.seal));
    await away.settle(login, projectsFor);
  };
  const load = async () => {
    poller.clear();
    if (closed) return;
    const login = await readLogin();
    await cloud.load({
      login,
      current: readLogin,
      reject: (device) => store.reject(device.token, device),
      catalog,
      teams,
      signal: shutdown.signal,
    });
    await managed.prune();
    // Another device can enable or disable a project while this host is idle.
    // Refresh successful lists too; local database events cannot announce remote membership changes.
    if (login && !closed) poller.schedule();
    await publish(await readLogin());
    if (!closed) changes.notify();
  };
  const refreshes = createAccountRefresh({
    load,
    publish: async () => {
      if (closed) return;
      // Setup notifications update owners without turning a failed attempt into an immediate retry.
      await publish(await readLogin(), false);
      if (!closed) changes.notify();
    },
    failed: (error) => {
      apiLogger.warn({ event: "account.refresh.failed", error }, "Cloud project sync update failed");
    },
  });
  const refresh = refreshes.refresh;
  const membership = createNativeTeamMembership({
    current,
    call,
    refresh,
    localProjectNames: teams.localProjectNames,
    managed,
  });
  const logout = createNativeLogout({ logins, readLogin, store, refresh });
  const status = () =>
    readNativeStatus({ environment: input.environment, readLogin, logins, store, cloud, catalog, copies });
  const deployment = createCloudDeploymentSettings({ store, logins, readLogin, refresh });
  const projectMembership = createProjectMembership({
    ...input,
    copies,
    catalog,
    current,
    status,
    sealPrivateData: privateData.seal,
  });
  return {
    ...catalog,
    deployment,
    workspaceSession: () => readLogin().then((login) => (login ? workspaceSession(login) : null)),
    workspaceRequest: createNativeWorkspaceRequests({ current, manager: call, shutdown: shutdown.signal }),
    publisherIdentity: createPublisherIdentity(current, call),
    ...projectMembership,
    projectParticipant,
    canApproveSession: createSessionApprovalCheck(copies, projectParticipant),
    privateData,
    ...nativeTeamActions(teams, membership, managed),
    managedProjectCopies: createManagedProjectCopies({ copies, login: readLogin, exists: input.projects.get }),
    canPublishProjectExtensions: canPublishProjectExtensions({ copies, readLogin, call }),
    ...createDeviceIdentity({ current, store, call }),
    sendDeviceCommand: commands.send,
    start(
      relay: (connections: RelayWorkbench[]) => Promise<void>,
      status: typeof projectStatus,
      recoverProject: Parameters<typeof missing.start>[0],
      retrySync: typeof retryProject = async () => {},
      sendCommand?: SendDeviceCommand,
      cloudReturn?: CloudReturn,
      onContinue?: ContinueProjectSync,
    ) {
      update = relay;
      away.connect(cloudReturn);
      retryProject = retrySync;
      continueSync = onContinue;
      if (sendCommand) commands.connect(sendCommand);
      projectStatus = status;
      missing.start(recoverProject);
      void refresh();
    },
    refresh,
    watch: changes.watch,
    login: deployment.login,
    loginStatus: (id: string) => ({ status: logins.status(id), ...logins.failure(id) }),
    cancelLogin: logins.cancel,
    status,
    ...createNativeProjectReaders({
      login: readLogin,
      exists: (id) => input.projects.get(id),
      read: (id, login) => catalog.fenceLocalStatus(id, login, () => readProjectStatus(id, login)),
      away: (id) => away.status(id),
    }),
    resolveReturnedChanges: (id: string, action: ProjectReturnAction) =>
      away.resolve(id, action, input.projects, refresh),
    continueProjectSync: createSyncContinuation(
      input.projects,
      current,
      (login) => (closed ? undefined : projectsFor(login)),
      () => continueSync,
    ),
    retryProjectSync: (projectId: string, sourceId?: string) =>
      retryProjectSync(projectId, input.projects, refresh, retryProject, sourceId),
    logout,
    ...createNativeDeviceActions({ current, call, logout }),
    async close() {
      closed = true;
      shutdown.abort();
      presence.close();
      poller.clear();
      update = async () => {};
      changes.close();
      // Startup account reads can still use the database; its owner closes only after they drain.
      await Promise.all([logins.close(), refreshes.done(), missing.close(), catalog.closeLocalRemovals()]);
    },
  };
};

export const nativeAccountFile = (databasePath: string, storageRoot: string, file?: string) =>
  file ?? join(databasePath === ":memory:" ? storageRoot : dirname(databasePath), "native-account.json");
