import type {
  AccountDevice,
  AccountLogin,
  AccountLoginStatus,
  AccountSignInProvider,
  AccountStatus,
  CloudDeploymentSelection,
  CloudDeploymentStatus,
  CreateTeamOptions,
  DeviceLogin,
  TeamAccount,
  TeamMembershipRead,
  TeamMembershipReadResult,
  TeamMembershipWrite,
  TeamMembershipWriteResult,
} from "../../account";
import type { CloudWorkspaceRequest, CloudWorkspaceResponse, CloudWorkspaceSession } from "../../cloud-workspaces";
import type { ProjectPlaceResult, ProjectReturnAction, ProjectSyncStatus } from "../../project-sync";

export type {
  AccountDevice,
  AccountLogin,
  AccountLoginProgress,
  AccountLoginStatus,
  AccountSignInError,
  AccountSignInProvider,
  AccountStatus,
  CloudDeploymentSelection,
  CloudDeploymentStatus,
  CreatedTeamInviteCode,
  CreateTeamOptions,
  DeviceLogin,
  ManagedExtension,
  TeamAccount,
  TeamExtensionPolicy,
  TeamInvitation,
  TeamInvitationView,
  TeamInviteCode,
  TeamMember,
  TeamMembershipRead,
  TeamMembershipReadResult,
  TeamMembershipWrite,
  TeamMembershipWriteResult,
  TeamOwnershipDecision,
  TeamOwnershipOffer,
  TeamProjectAccess,
} from "../../account";
export type {
  ProjectPlaceResult,
  ProjectReturnAction,
  ProjectReturnRecord,
  ProjectSyncFile,
  ProjectSyncSource,
  ProjectSyncState,
  ProjectSyncStatus,
} from "../../project-sync";

/**
 * This device's Cloud account, the account's devices, and each project's sync status.
 * Methods that take a project id use the current project when it is omitted.
 * Listen to `accountEvents.projectSyncChanged` for sync status changes.
 * Listen to `accountEvents.changed` for account changes, including `signInRequired`.
 */
export interface ExtensionAccountApi {
  /** Verified device owner only; works signed out. Deletion seals private storage permanently for this project.
   * Owner export uses the finite HTTP client download, rather than a durable extension command result. */
  projectPrivacy?: {
    status(projectId?: string): Promise<ProjectPrivacyStatus>;
    /** Available through an interactive owner surface. */
    delete?(projectId?: string): Promise<void>;
  };
  status(): Promise<AccountStatus>;
  deployment(): Promise<CloudDeploymentStatus>;
  selectDeployment(selection: CloudDeploymentSelection): Promise<CloudDeploymentStatus>;
  /** Captures the current login generation for a workspace operation. It grants no access on its own. */
  workspaceSession(): Promise<CloudWorkspaceSession | null>;
  /** Sends a workspace operation with the native account's scoped grant. The caller never receives credentials. */
  workspaceRequest(request: CloudWorkspaceRequest): Promise<CloudWorkspaceResponse>;
  /** Creates a team owned by the signed-in person. Pass the displayed identity to reject a changed sign-in. */
  createTeam(
    name: string,
    expected?: Pick<DeviceLogin, "accountId" | "managerOrigin">,
    options?: CreateTeamOptions,
  ): Promise<TeamAccount>;
  readTeamMembership<Request extends TeamMembershipRead>(
    request: Request,
    expected?: Pick<DeviceLogin, "accountId" | "managerOrigin">,
  ): Promise<TeamMembershipReadResult<Request>>;
  writeTeamMembership<Request extends TeamMembershipWrite>(
    request: Request,
    expected?: Pick<DeviceLogin, "accountId" | "managerOrigin">,
  ): Promise<TeamMembershipWriteResult<Request>>;
  /**
   * Starts a native browser sign-in. Omit the address to use the host's account service. Open `url` in a browser on
   * the computer that runs Prompt Studio, then poll `loginStatus` until it is no longer pending.
   * Starting another sign-in closes the previous pending callback on this device. `status().loginAttempt`
   * and `accountEvents.changed` expose the same operation to every view and extension.
   */
  login(managerOrigin?: string, provider?: AccountSignInProvider): Promise<AccountLogin>;
  loginStatus(id: string): Promise<AccountLoginStatus>;
  /** Cancels a pending sign-in. Returns `complete` when the sign-in had already finished. */
  cancelLogin(id: string): Promise<Exclude<AccountLoginStatus, "pending">>;
  /**
   * Signs this device out. Local data stays. `removed` is false when the account service could
   * not be reached; remove the device from another one later.
   */
  logout(): Promise<{ removed: boolean }>;
  /** The account's devices with their presence. `current` marks this device. */
  devices(): Promise<AccountDevice[]>;
  renameDevice(id: string, name: string): Promise<void>;
  /** Stops the device from renewing Cloud access. Removing the current device signs it out. */
  removeDevice(id: string): Promise<void>;
  projectSyncStatus(projectId?: string): Promise<ProjectSyncStatus>;
  /** Cancels and drains just this source before retrying; local work and checkpoints stay. */
  retryProjectSyncSource(sourceId: string, projectId?: string): Promise<void>;
  /** Syncs the project on every device of the account that has it. */
  syncProject(projectId?: string): Promise<void>;
  /**
   * Puts the project in a team the person owns, or without a team on their own devices. It starts syncing if it was
   * local, and keeps its history if it synced somewhere else. Everyone who has it follows by themselves.
   */
  moveProject(to: { teamAccountId?: string }, projectId?: string): Promise<ProjectPlaceResult>;
  /**
   * Makes the project local on every device. Each device keeps its copy and the encrypted
   * Cloud data stays, so syncing again merges the copies.
   */
  stopProjectSync(projectId?: string): Promise<void>;
  /**
   * Settles this device's changes from its time away. `apply` uploads a held return; fields another
   * device changed meanwhile still keep that device's values. `discard` drops held changes and takes
   * Cloud's copy. `dismiss` clears the list of replaced changes.
   */
  resolveReturnedChanges(action: ProjectReturnAction, projectId?: string): Promise<void>;
}

export interface ProjectPrivacyStatus {
  sealed: boolean;
  decisionRequired: boolean;
  entries: { extensionId: string; key: string }[];
}
