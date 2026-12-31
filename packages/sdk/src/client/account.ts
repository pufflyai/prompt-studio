import {
  type AccountDevice,
  type AccountLogin,
  type AccountLoginProgress,
  type AccountLoginStatus,
  type AccountSignInProvider,
  type AccountStatus,
  type BillingSeatsQuote,
  type BillingSeatsResult,
  type BillingStatus,
  type CloudDeploymentSelection,
  type CloudDeploymentStatus,
  type CloudProjectCatalog,
  type CloudProjectDeletion,
  type CreateTeamOptions,
  type DeleteCloudProjectInput,
  type DeviceCommand,
  type DownloadCloudProjectInput,
  type DownloadCloudProjectResult,
  type LocalRemovalPreflight,
  localRemovalConflictSchema,
  type ProjectCopyDevice,
  type ProjectPlaceResult,
  type ProjectReturnAction,
  type ProjectSyncStatus,
  type RemoveLocalProjectInput,
  type RemoveLocalProjectResult,
  type TeamAccount,
  type TeamMembershipRead,
  type TeamMembershipReadResult,
  type TeamMembershipWrite,
  type TeamMembershipWriteResult,
} from "pst-api-contracts";
import type { ProjectPrivacyStatus } from "pst-api-contracts/extension-kernel";
import { verifyAccountLogin } from "../internal/account-login";
import { PstdioApiError, type RequestFn } from "./request";

export type {
  AccountDevice,
  AccountSignInProvider,
  AccountStatus,
  BillingSeatsQuote,
  BillingSeatsResult,
  BillingStatus,
  CloudDeploymentSelection,
  CloudDeploymentStatus,
  DeviceLogin,
} from "pst-api-contracts";

type Ok = { ok: boolean };
export type AccountReadIdentity = { accountId: string; managerOrigin: string };
type AccountReadOptions = { signal?: AbortSignal };

export class LocalRemovalConflictError extends PstdioApiError {
  constructor(
    message: string,
    readonly preflight: LocalRemovalPreflight,
  ) {
    super(message, 409, "project_local_removal_discard_required", preflight);
    this.name = "LocalRemovalConflictError";
  }
}

const localRemovalError = (error: unknown) => {
  if (!(error instanceof PstdioApiError) || error.status !== 409) return error;
  const parsed = localRemovalConflictSchema.safeParse({
    code: error.code,
    error: error.message,
    details: error.details,
  });
  return parsed.success ? new LocalRemovalConflictError(parsed.data.error, parsed.data.details) : error;
};

export const expectedIdentityQuery = (expected?: AccountReadIdentity | null) => {
  if (expected === undefined) return "";
  const query = new URLSearchParams(
    expected === null ? { local: "true" } : { accountId: expected.accountId, managerOrigin: expected.managerOrigin },
  );
  return `?${query.toString()}`;
};

type ProjectCopyOptions = AccountReadOptions & { expectedDevice?: ProjectCopyDevice };
type ProjectOwnerOptions = ProjectCopyOptions & { expected?: AccountReadIdentity };

const projectCopyQuery = (options?: ProjectOwnerOptions & { accountId?: string }) => {
  const query = new URLSearchParams();
  const { expectedDevice, expected, accountId } = options ?? {};
  if (expected) {
    query.set("accountId", expected.accountId);
    query.set("managerOrigin", expected.managerOrigin);
  } else if (accountId) {
    query.set("accountId", accountId);
  }
  if (expectedDevice) {
    query.set("deviceAccountId", expectedDevice.accountId);
    query.set("deviceManagerOrigin", expectedDevice.managerOrigin);
    query.set("deviceId", expectedDevice.deviceId);
  }
  return query.size ? `?${query.toString()}` : "";
};

const projectCopyBody = <T extends { expectedDevice?: ProjectCopyDevice }>(input: T) => {
  if (!input.expectedDevice) return input;
  const { accountId, managerOrigin, deviceId } = input.expectedDevice;
  return { ...input, expectedDevice: { accountId, managerOrigin, deviceId } };
};

export const createAccountClient = (request: RequestFn) => {
  const device = (id: string) => `/v1/account/devices/${encodeURIComponent(id)}`;
  const project = (id: string) => `/v1/account/projects/${encodeURIComponent(id)}`;
  const login = (id: string) => `/v1/account/login/${encodeURIComponent(id)}`;
  return {
    projectPrivacy: {
      status: (projectId: string) => request<ProjectPrivacyStatus>(`${project(projectId)}/private-data/status`),
      /** Seals writes and downloads a finite owner export. Keep it outside every project folder. */
      export: (projectId: string) =>
        request<{ extensionId: string; key: string; text: string }[]>(`${project(projectId)}/private-data/export`, {
          method: "POST",
        }),
      delete: (projectId: string) => request<Ok>(`${project(projectId)}/private-data/delete`, { method: "POST" }),
    },
    /** Sends an online-only action to one of your devices. Commands are never saved for later delivery. */
    sendDeviceCommand: (projectId: string, deviceId: string, command: DeviceCommand, signal?: AbortSignal) =>
      request<{ status: number; body: unknown }>(
        `${project(projectId)}/devices/${encodeURIComponent(deviceId)}/commands`,
        { method: "POST", body: command, signal },
      ),
    deployment: () => request<CloudDeploymentStatus>("/v1/account/deployment"),
    selectDeployment: (selection: CloudDeploymentSelection) =>
      request<CloudDeploymentStatus>("/v1/account/deployment", { method: "PUT", body: selection }),
    /** Uses the host's account service when no address is supplied. */
    async login(managerOrigin?: string, provider?: AccountSignInProvider) {
      const attempt = await request<AccountLogin>("/v1/account/login", {
        method: "POST",
        body: { managerOrigin, provider },
      });
      return verifyAccountLogin(attempt, provider, (id) => request(login(id), { method: "DELETE" }));
    },
    loginStatus: (id: string) => request<AccountLoginProgress>(login(id)),
    /** Cancels a pending sign-in. A sign-in that already completed stays complete. */
    cancelLogin: (id: string) =>
      request<Ok & { status: Exclude<AccountLoginStatus, "pending"> }>(login(id), { method: "DELETE" }),
    billing: {
      /** The subscription of the signed-in person. Null means that the Cloud service has no payments. */
      status: (options?: AccountReadOptions & { expected?: AccountReadIdentity }) =>
        request<BillingStatus | null>(`/v1/account/billing${expectedIdentityQuery(options?.expected)}`, {
          signal: options?.signal,
        }),
      /** Creates a payment page for a new subscription with this many seats, or for a payment that failed. */
      checkout: (seats: number, expected?: AccountReadIdentity) =>
        request<{ url: string }>("/v1/account/billing/checkout", { method: "POST", body: { seats, expected } }),
      /** What this many seats cost now, for the rest of the paid time, and with each next payment. */
      quoteSeats: (seats: number, options?: AccountReadOptions & { expected?: AccountReadIdentity }) => {
        const query = new URLSearchParams({ seats: String(seats), ...options?.expected });
        return request<BillingSeatsQuote>(`/v1/account/billing/seats?${query}`, { signal: options?.signal });
      },
      /**
       * Changes the number of seats. More seats are charged to the saved payment method at once. If the result has a
       * `url`, the new seats start after the person paid on that page.
       */
      setSeats: (seats: number, expected?: AccountReadIdentity) =>
        request<BillingSeatsResult>("/v1/account/billing/seats", { method: "POST", body: { seats, expected } }),
      /** Creates a page for the payment method and the invoices. */
      portal: (expected?: AccountReadIdentity) =>
        request<{ url: string }>("/v1/account/billing/portal", { method: "POST", body: { expected } }),
      /** Ends the subscription at the end of the paid time, or keeps it. */
      setCancellation: (cancel: boolean, expected?: AccountReadIdentity) =>
        request<BillingStatus>("/v1/account/billing/cancellation", { method: "POST", body: { cancel, expected } }),
    },
    /** `refresh` also looks for projects that the teams got since the last refresh, and waits for the result. */
    teams: (options?: AccountReadOptions & { refresh?: boolean }) =>
      request<TeamAccount[]>(`/v1/account/teams${options?.refresh ? "?refresh=true" : ""}`, {
        signal: options?.signal,
      }),
    createTeam: (name: string, expected?: AccountReadIdentity, options?: CreateTeamOptions) =>
      request<TeamAccount>("/v1/account/teams", { method: "POST", body: { name, expected, options } }),
    readTeamMembership: <Input extends TeamMembershipRead>(input: Input, expected?: AccountReadIdentity) =>
      request<TeamMembershipReadResult<Input>>("/v1/account/team-membership/read", {
        method: "POST",
        body: { request: input, expected },
      }),
    writeTeamMembership: <Input extends TeamMembershipWrite>(input: Input, expected?: AccountReadIdentity) =>
      request<TeamMembershipWriteResult<Input>>("/v1/account/team-membership/write", {
        method: "POST",
        body: { request: input, expected },
      }),
    /** Reads known Cloud membership, device presence, and outstanding deletion operations. */
    projectsCatalog: (options?: ProjectCopyOptions & { accountId?: string }) =>
      request<CloudProjectCatalog>(`/v1/account/projects${projectCopyQuery(options)}`, { signal: options?.signal }),
    /** Inspects current upload certainty and what removing this device's copy would clean up. */
    projectLocalRemoval: (projectId: string, options?: ProjectCopyOptions) =>
      request<LocalRemovalPreflight>(`${project(projectId)}/local-removal${projectCopyQuery(options)}`, {
        signal: options?.signal,
      }),
    /** Requires explicit discard acknowledgement when a fresh host check finds pending or unknown upload state. */
    removeLocalProject: (projectId: string, input: RemoveLocalProjectInput = {}, options?: AccountReadOptions) =>
      request<RemoveLocalProjectResult>(`${project(projectId)}/remove-local`, {
        ...options,
        method: "POST",
        body: projectCopyBody(input),
      }).catch((error: unknown) => {
        throw localRemovalError(error);
      }),
    /**
     * Explicitly requests a device copy and returns its current download state. `folder` chooses where the
     * project's files go on this device.
     */
    downloadCloudProject: (projectId: string, options?: ProjectOwnerOptions & DownloadCloudProjectInput) =>
      request<DownloadCloudProjectResult>(`${project(projectId)}/download${projectCopyQuery(options)}`, {
        signal: options?.signal,
        method: "POST",
        ...(options?.folder ? { body: { folder: options.folder } } : {}),
      }),
    /** Starts or resumes permanent Cloud deletion. The receipt reports whether cleanup has completed. */
    deleteCloudProject: (projectId: string, input: DeleteCloudProjectInput, options?: AccountReadOptions) =>
      request<CloudProjectDeletion>(`${project(projectId)}/delete-cloud`, {
        ...options,
        method: "POST",
        body: projectCopyBody(input),
      }),
    /** Reads an authoritative deletion receipt without requiring a device copy. */
    projectDeletionStatus: (projectId: string, options?: ProjectOwnerOptions) =>
      request<CloudProjectDeletion>(`${project(projectId)}/deletion${projectCopyQuery(options)}`, {
        signal: options?.signal,
      }),
    /** An explicit null expectation means signed out; omission preserves unspecified caller authority. */
    projectSyncStatus: (projectId: string, options?: { signal?: AbortSignal; expected?: AccountReadIdentity | null }) =>
      request<ProjectSyncStatus>(`${project(projectId)}/sync${expectedIdentityQuery(options?.expected)}`, {
        signal: options?.signal,
      }),
    retryProjectSyncSource: (projectId: string, sourceId: string) =>
      request<Ok>(`${project(projectId)}/sync/sources/${encodeURIComponent(sourceId)}/retry`, { method: "POST" }),
    /** Retries project discovery, downloads, and activation of its synced extensions immediately. */
    retryProjectSync: (projectId: string) => request<Ok>(`${project(projectId)}/retry`, { method: "POST" }),
    /** Includes account feature grants. `features` is null until discovery or when signed out. */
    status: (options?: { signal?: AbortSignal }) => request<AccountStatus>("/v1/account", options),
    /** `removed` is false when the account service could not be reached; remove the device from another one. */
    logout: () => request<Ok & { removed: boolean }>("/v1/account/logout", { method: "POST" }),
    devices: (options?: { signal?: AbortSignal; expected?: AccountReadIdentity }) =>
      request<AccountDevice[]>(`/v1/account/devices${expectedIdentityQuery(options?.expected)}`, {
        signal: options?.signal,
      }),
    renameDevice: (id: string, name: string) => request<Ok>(`${device(id)}/rename`, { method: "POST", body: { name } }),
    removeDevice: (id: string) => request<Ok>(`${device(id)}/remove`, { method: "POST" }),
    /** Makes a local project a cloud project of the logged-in account. */
    syncProject: (projectId: string) => request<Ok>(project(projectId), { method: "PUT" }),
    /**
     * Puts a project in a team you own, or without a team on your own devices. It starts syncing if it was local, and
     * keeps its history if it synced somewhere else. With `expected`, it fails if another person signed in meanwhile.
     */
    moveProject: (projectId: string, to: { teamAccountId?: string } = {}, expected?: AccountReadIdentity) =>
      request<ProjectPlaceResult>(`${project(projectId)}/place`, { method: "PUT", body: { ...to, expected } }),
    /** Stops syncing a cloud project. Every device keeps its local copy. */
    stopProjectSync: (projectId: string) => request<Ok>(project(projectId), { method: "DELETE" }),
    /** Applies or discards a held return, or clears the replaced-changes list, on this device. */
    resolveReturnedChanges: (projectId: string, action: ProjectReturnAction) =>
      request<Ok>(`${project(projectId)}/returned-changes`, { method: "POST", body: { action } }),
  };
};
export type AccountClient = ReturnType<typeof createAccountClient>;
