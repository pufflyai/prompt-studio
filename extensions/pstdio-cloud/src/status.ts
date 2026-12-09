import type { AccountStatus, ProjectSyncStatus } from "@pstdio/sdk/extensions";
import type { CloudProjectState } from "./project-state";

const sourceStatus = (sync: ProjectSyncStatus) => {
  if (sync.sources) {
    const files = sync.sources.flatMap((source) => source.files).filter((file) => file.status === "active");
    if (files.some((file) => file.direction === "download"))
      return { key: "downloading", icon: "cloud-download", active: true };
    if (files.some((file) => file.direction === "upload"))
      return { key: "uploading", icon: "cloud-upload", active: true };
    if (sync.sources.some((source) => !source.connected)) return { key: "offline", icon: "wifi-off", warning: true };
    if (sync.sources.some((source) => source.busy)) return { key: "checking", icon: "cloud-upload", active: true };
    if (sync.state !== "synced") return { key: "waiting", icon: "clock", warning: true };
  }
};

/**
 * Relay access and management rights for the open project. A team project whose team is missing from the
 * account (for example while the manager is offline) keeps the account-level relay until the team resolves;
 * controls that need team data stay limited to explicit project grants.
 */
export const cloudProjectAccount = (account: AccountStatus | undefined, projectId: string | undefined) => {
  const owningTeamId = projectId
    ? (account?.teamProjectOwners?.[projectId] ?? account?.teamProjects?.[projectId])
    : undefined;
  const owningTeam = account?.teamAccounts?.find((team) => team.accountId === owningTeamId);
  const projectRelay = owningTeam ? Boolean(owningTeam.features.relay) : account?.features?.relay;
  const hasProjectGrant = Boolean(projectId && owningTeamId && account?.teamProjects?.[projectId] === owningTeamId);
  return {
    owningTeamId,
    owningTeamName: owningTeam?.name,
    projectRelay,
    canManageProject: projectRelay && (!owningTeamId || owningTeam?.role === "owner" || hasProjectGrant),
    // The manager's project access list is authoritative even when Relay excludes the project.
    canReadTeamProjectAccess: Boolean(owningTeam || hasProjectGrant),
  };
};

export const cloudStatus = (
  account: AccountStatus | undefined,
  sync: ProjectSyncStatus | undefined,
  project?: CloudProjectState,
  online = true,
  relay = account?.features?.relay,
) => {
  if (!online || sync?.state === "offline") return { key: "offline", icon: "wifi-off", warning: true };
  if (!account || !sync) return { key: "loading", icon: "cloud" };
  if (account.signInRequired) return { key: "signInAgain", icon: "user-round-key", warning: true };
  if (!account.login) return { key: "signIn", icon: "user-round-key" };
  if (!relay) return { key: "signedIn", icon: "cloud" };
  if (sync.state === "local") return { key: "local", icon: "cloud-off" };
  if (sync.state === "needs-attention") return { key: "attention", icon: "triangle-alert", warning: true };
  const source = sourceStatus(sync);
  if (source) return { ...source, percent: undefined, count: undefined };
  if (sync.state === "first-download-incomplete") {
    const progress = sync.download;
    const percent =
      progress?.total && progress.completed < progress.total
        ? Math.floor((progress.completed / progress.total) * 100)
        : undefined;
    return { key: "downloading", icon: "cloud-download", warning: true, active: true, percent };
  }
  if (sync.state === "waiting-to-sync") {
    return { key: "syncing", icon: "cloud-upload", active: true, count: sync.pendingItems };
  }
  if (project?.state === "failed") return { key: "attention", icon: "triangle-alert", warning: true };
  if (project?.state === "preparing" && sync.offlineReady) return { key: "preparing", icon: "folder", active: true };
  return { key: "synced", icon: "circle-check", success: true };
};
