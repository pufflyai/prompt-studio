import type { AccountSignInError, AccountSignInProvider, TeamAccount } from "pst-sync-contracts";

export {
  type AccountSignInError,
  type AccountSignInProvider,
  accountSignInProviderSchema,
  type BillingSeatsQuote,
  type BillingSeatsResult,
  type BillingStatus,
  type CreatedTeamInvitation,
  type CreatedTeamInviteCode,
  type JoinedTeam,
  type ManagedExtension,
  type TeamAccount,
  type TeamExtensionPolicy,
  type TeamInvitation,
  type TeamInvitationView,
  type TeamInviteCode,
  type TeamMember,
  type TeamMembershipRead,
  type TeamMembershipReadResult,
  type TeamMembershipWrite,
  type TeamMembershipWriteResult,
  type TeamOwnershipDecision,
  type TeamOwnershipOffer,
  type TeamProjectAccess,
  teamMembershipReadSchema,
  teamMembershipWriteSchema,
} from "pst-sync-contracts";

export interface CloudDeploymentStatus {
  /** An explicit deployment setting. Null uses the host environment or hosted default. */
  deploymentOrigin: string | null;
  managerOrigin: string;
  activeManagerOrigin: string | null;
  /** Enabled choices in preference order. Omitted while signed in or on older hosts. Empty when discovery is unavailable. */
  signInProviders?: AccountSignInProvider[];
}

export interface CloudDeploymentSelection {
  deploymentOrigin: string | null;
  confirmed?: boolean;
}

export interface CreateTeamOptions {
  /** Every member can open every project in the team. Without it, each person needs access to each project. */
  membersOpenAllProjects?: boolean;
}

/** This device's cloud login. The device credential stays in the native host. */
export interface DeviceLogin {
  managerOrigin: string;
  relayOrigin: string;
  accountId: string;
  deviceId: string;
  /** Verified email when provided by the account service. */
  email?: string;
}

export interface AccountStatus {
  login: DeviceLogin | null;
  teamAccounts?: TeamAccount[];
  /** Owning team account IDs for Cloud projects visible to the current user. */
  teamProjects?: Record<string, string>;
  /** Ownership of local team copies persists when sync is paused or the manager is offline. */
  teamProjectOwners?: Record<string, string>;
  /**
   * False if this device has team projects, but not every team said yet which projects it has now.
   * `teamProjects` can then miss some. Otherwise this field is missing.
   */
  teamProjectsLoaded?: boolean;
  /**
   * Projects that Cloud still moves because this person asked for it, with the account ID each one moves to. Until the
   * move ends, a project syncs in its current place.
   */
  movingProjects?: Record<string, string>;
  /**
   * Projects that stopped syncing because their account has no Cloud access now, with that account's ID. They sync
   * again when it has access.
   */
  pausedProjects?: Record<string, string>;
  /** Latest device-native sign-in. Starting another closes the previous pending callback. No credential or URL is exposed. */
  loginAttempt?: { id: string } & AccountLoginProgress;
  /** True after the manager rejects this device credential. Cleared by a new sign-in or explicit sign-out. */
  signInRequired?: boolean;
  /** Last loaded account grants, or null before discovery or when signed out. Relay enables Cloud early access. */
  features: { relay: boolean } | null;
  /** Cloud projects of the account. This device syncs the ones that exist on it. */
  cloudProjects: string[];
  /** False until this device knows this account's Cloud membership from the manager or its local cache. */
  cloudProjectsLoaded: boolean;
}

export interface AccountDevice {
  id: string;
  name: string;
  platform: string;
  createdAt: string;
  lastSeenAt: string;
  /** The account service heard from this device within its presence lease window. */
  online: boolean;
  /** True for the device that answered the request. */
  current: boolean;
}

/** A native browser sign-in. Open `url` in a browser on the computer that runs Prompt Studio. */
export interface AccountLogin {
  id: string;
  url: string;
}

export type AccountLoginStatus = "pending" | "complete" | "failed";
export type AccountLoginProgress = { status: AccountLoginStatus; error?: AccountSignInError };
