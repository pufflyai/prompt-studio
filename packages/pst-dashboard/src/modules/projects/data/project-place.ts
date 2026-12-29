import type { AccountStatus } from "@pstdio/sdk/client";
import { useScopedQuery } from "@pstdio/sdk/extensions/react";
import { useMutation, useMutationState } from "@tanstack/react-query";
import { getRuntimeApiClient } from "@/lib/api";
import { getDashboardAccountStatusQuery } from "@/lib/scoped-queries";
import { getRuntimeCollections } from "@/lib/sync/collections";
import { projectTeamAccountId } from "./project-copy-scope";

/** Where a project syncs: nowhere, on the person's own devices, or in the team with this account ID. */
export type ProjectPlace = "device" | "you" | (string & {});

export const isTeamPlace = (place: ProjectPlace) => place !== "device" && place !== "you";

const listedPlace = (account: AccountStatus | undefined, projectId: string): ProjectPlace =>
  account?.teamProjects?.[projectId] ?? (account?.cloudProjects.includes(projectId) ? "you" : "device");

/** This device's copy belongs to a team that did not say yet whether it still has the project. */
export const isPlaceUnconfirmed = (account: AccountStatus | undefined, projectId: string) =>
  Boolean(
    account?.login &&
      projectTeamAccountId(account, projectId) &&
      listedPlace(account, projectId) === "device" &&
      (!account.cloudProjectsLoaded || account.teamProjectsLoaded === false),
  );

/** A project that may still be shared never counts as local. */
export const projectPlace = (account: AccountStatus | undefined, projectId: string): ProjectPlace =>
  (isPlaceUnconfirmed(account, projectId) && projectTeamAccountId(account, projectId)) ||
  listedPlace(account, projectId);

/** Teams this person owns. Only the owner adds a project to a team or takes it out. */
export const ownedTeams = (account?: AccountStatus) =>
  account?.teamAccounts?.filter((team) => team.role === "owner") ?? [];

export const hasCloudAccess = (account?: AccountStatus) =>
  Boolean(account?.features?.relay || account?.teamAccounts?.some((team) => team.features.relay));

export const canChangePlace = (account: AccountStatus | undefined, projectId: string) => {
  if (!account?.login || account.signInRequired || !account.cloudProjectsLoaded) return false;
  if (isPlaceUnconfirmed(account, projectId)) return false;
  const teamId = projectTeamAccountId(account, projectId);
  if (teamId) return ownedTeams(account).some((team) => team.accountId === teamId);
  return hasCloudAccess(account);
};

interface PlaceChange {
  projectId: string;
  to: ProjectPlace;
}

/** Another person who signs in here must not see these changes. */
const changesOf = (account?: AccountStatus) => [
  "project-place",
  account?.login?.managerOrigin,
  account?.login?.accountId,
];

/** The change outlives the view that started it. `useProjectPlace` shows its progress wherever the project is open. */
export const useChangePlace = () => {
  const runtime = getRuntimeCollections();
  const { data: account } = useScopedQuery(getDashboardAccountStatusQuery(runtime));
  return useMutation({
    mutationKey: changesOf(account),
    // A failure stays until the person chooses again.
    gcTime: Number.POSITIVE_INFINITY,
    // Moving a project hours later, when the network returns, would surprise the person.
    networkMode: "always",
    async mutationFn({ projectId, to }: PlaceChange) {
      const actions = getRuntimeApiClient(runtime).account;
      let state: "moved" | "moving" = "moved";
      if (to === "device") await actions.stopProjectSync(projectId);
      else ({ state } = await actions.moveProject(projectId, to === "you" ? {} : { teamAccountId: to }));
      await getDashboardAccountStatusQuery(runtime)
        .refresh()
        .catch(() => undefined);
      return state;
    },
  });
};

export const useProjectPlace = (projectId: string) => {
  const { data: account } = useScopedQuery(getDashboardAccountStatusQuery());
  const change = useMutationState({
    filters: {
      mutationKey: changesOf(account),
      predicate: ({ state }) => (state.variables as PlaceChange)?.projectId === projectId,
    },
    select: ({ state }) => ({
      to: (state.variables as PlaceChange).to,
      status: state.status,
      result: state.data,
      error: state.error,
    }),
  }).at(-1);
  const current = projectPlace(account, projectId);
  const pending = change?.status === "pending";
  return {
    account,
    /** The place the person chose, also while the project still moves there. */
    place: pending ? change.to : current,
    pending,
    unconfirmed: isPlaceUnconfirmed(account, projectId),
    /** Cloud finishes this move by itself. Until then the project syncs in its current place. */
    movingTo: change?.result === "moving" && change.to !== current ? change.to : undefined,
    error: change?.status === "error" ? change.error : undefined,
  };
};
