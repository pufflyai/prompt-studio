import type { TeamAccount } from "pst-sync-contracts";
import { apiLogger } from "../../lib/logger";
import type { RelayWorkbench } from "../relay/runtime";
import { matchesManagerLogin, type readManagerAccount } from "./manager-account";
import { ManagerRequestDenied } from "./manager-client";
import { partitionCloudProjects } from "./missing-project-recovery";
import { type DeviceLogin, type ScopedDeviceLogin, scopeDeviceLogin, signedInIdentity } from "./native-store";
import type { createNativeTeams } from "./native-teams";
import type { createProjectCloudCatalog } from "./project-cloud-catalog";

type CloudRoster = Awaited<ReturnType<typeof readManagerAccount>>;
const denied = (error: unknown) => error instanceof ManagerRequestDenied && error.status === 401;

const connectionFor = (login: ScopedDeviceLogin, workbenchId: string, grantId?: string): RelayWorkbench => ({
  accountId: login.accountId,
  ...(login.userId && { userId: login.userId }),
  ...(grantId && { grantId }),
  workbenchId,
  environmentId: login.deviceId,
  relayOrigin: login.relayOrigin,
  managerOrigin: login.managerOrigin,
  renewalGrant: login.token,
});

type Follow = ReturnType<ReturnType<typeof createNativeTeams>["follower"]>;
interface LoadInput {
  login: DeviceLogin | null;
  current: () => Promise<DeviceLogin | null>;
  reject: (login: DeviceLogin) => Promise<unknown>;
  catalog: Pick<ReturnType<typeof createProjectCloudCatalog>, "readCloud">;
  teams: Pick<ReturnType<typeof createNativeTeams>, "read" | "acceptDiscovery" | "follower" | "forgetDeparted">;
  signal: AbortSignal;
}

export const createNativeCloudState = () => {
  let personal: CloudRoster | undefined;
  let teamAccounts: TeamAccount[] = [];
  let teams = new Map<string, CloudRoster>();
  let online = false;
  /** Whether the last refresh read every team of this account. */
  let teamsRead = false;
  const scopesFor = (login: DeviceLogin | null) =>
    [personal, ...teams.values()].filter(
      (snapshot): snapshot is CloudRoster => snapshot !== undefined && matchesManagerLogin(snapshot, login),
    );
  const clear = () => {
    personal = undefined;
    teamAccounts = [];
    teams.clear();
    teamsRead = false;
  };

  /** A project can leave the personal list for an owned team that could not be read. It stays here until it was. */
  const keepDeparted = (before: CloudRoster | undefined) => {
    if (!personal || !before || !teamAccounts.some(({ role }) => role === "owner")) return;
    const known = new Set([
      ...[personal, ...teams.values()].flatMap(({ ids }) => ids),
      ...(personal.deletions ?? []).map(({ workbenchId }) => workbenchId),
    ]);
    personal = { ...personal, ids: [...personal.ids, ...before.ids.filter((id) => !known.has(id))] };
  };

  const readTeam = async (
    login: DeviceLogin,
    team: TeamAccount,
    catalog: Pick<ReturnType<typeof createProjectCloudCatalog>, "readCloud">,
    accept: ReturnType<typeof createNativeTeams>["acceptDiscovery"],
    follow: Follow,
    signal: AbortSignal,
  ) => {
    try {
      const scoped = scopeDeviceLogin(login, team.accountId);
      const snapshot = await catalog.readCloud(scoped, signal);
      // A colleague's access can have ended before the project moved here. Only the owner's surely continued, so the
      // changes that anyone else made meanwhile are checked like those of a new grant.
      const { movedFrom, grantIds } = snapshot;
      await follow(team.accountId, { movedFrom, ...(team.role === "owner" && { grantIds }) });
      const ids: string[] = [];
      for (const id of snapshot.ids) {
        if (await accept(login, connectionFor(scoped, id, snapshot.grantIds?.[id]))) ids.push(id);
      }
      return { snapshot: { ...snapshot, ids }, complete: true };
    } catch (error) {
      if (denied(error)) return { complete: true };
      const previous = teams.get(team.accountId);
      return { snapshot: matchesManagerLogin(previous, login) ? previous : undefined, complete: false };
    }
  };

  const loadTeams = async (input: LoadInput, login: DeviceLogin, follow: Follow, before: CloudRoster | undefined) => {
    const { catalog, signal } = input;
    const listed = await input.teams.read(login, signal).catch(() => undefined);
    const reads =
      listed &&
      (await Promise.all(
        listed.map((team) => readTeam(login, team, catalog, input.teams.acceptDiscovery, follow, signal)),
      ));
    if (!matchesManagerLogin(personal, await input.current())) return;
    if (reads) {
      teams = new Map(reads.flatMap(({ snapshot }) => (snapshot ? [[snapshot.accountId, snapshot]] : [])));
      teamAccounts = listed;
    }
    const complete = reads?.every((read) => read.complete);
    teamsRead = complete ?? false;
    if (complete) await input.teams.forgetDeparted(login);
    else keepDeparted(before);
  };

  const snapshotFor = (login: ScopedDeviceLogin) => {
    const snapshot = login.userId ? teams.get(login.accountId) : personal;
    return matchesManagerLogin(snapshot, { ...login, ...signedInIdentity(login) }) ? snapshot : undefined;
  };
  return {
    online: () => online,
    personal: () => personal,
    snapshot: snapshotFor,
    membershipRemoved(login: ScopedDeviceLogin, id: string) {
      const snapshot = snapshotFor(login);
      if (snapshot) snapshot.ids = snapshot.ids.filter((member) => member !== id);
    },
    projectsFor: (login: DeviceLogin | null) =>
      matchesManagerLogin(personal, login) ? scopesFor(login).flatMap(({ ids }) => ids) : undefined,
    teamsRead: (login: DeviceLogin | null) => teamsRead && matchesManagerLogin(personal, login),
    pausedProjects(login: DeviceLogin | null) {
      const paused = scopesFor(login).flatMap(({ accountId, pausedProjects = [] }) =>
        pausedProjects.map((id) => [id, accountId]),
      );
      return paused.length > 0 ? { pausedProjects: Object.fromEntries(paused) as Record<string, string> } : {};
    },
    teamStatus(login: DeviceLogin | null) {
      if (!matchesManagerLogin(personal, login) || !teamAccounts.length) return {};
      return {
        teamAccounts,
        teamProjects: Object.fromEntries(
          scopesFor(login)
            .filter(({ userId }) => userId !== undefined)
            .flatMap(({ accountId, ids }) => ids.map((id) => [id, accountId])),
        ),
      };
    },
    async load(input: LoadInput) {
      const { login, catalog, signal } = input;
      online = false;
      if (!login) {
        clear();
        return;
      }
      if (!matchesManagerLogin(personal, login)) clear();
      const before = personal;
      const follow = input.teams.follower(login);
      try {
        personal = await catalog.readCloud(login, signal);
        await follow(login.accountId, personal);
        online = true;
      } catch (error) {
        if (denied(error)) {
          await input.reject(login);
          clear();
        } else if (!signal.aborted) {
          teamsRead = false;
          apiLogger.warn({ event: "account.cloud_projects.unavailable" }, "Cloud projects will load later");
        }
        return;
      }
      await loadTeams(input, login, follow, before);
    },
    async connections(input: {
      login: DeviceLogin | null;
      catalog: Pick<ReturnType<typeof createProjectCloudCatalog>, "withdrawnProjectIds">;
      accept: ReturnType<typeof createNativeTeams>["acceptDiscovery"];
      exists: (id: string) => Promise<unknown>;
      recovering: (id: string) => boolean;
    }) {
      const { login } = input;
      if (!login) return { local: [], absent: [] };
      const grouped = await Promise.all(
        scopesFor(login).map(async (snapshot) => {
          const scoped = scopeDeviceLogin(login, snapshot.accountId);
          const candidates = [];
          for (const id of snapshot.ids) {
            const connection = connectionFor(scoped, id, snapshot.grantIds?.[id]);
            if (await input.accept(login, connection)) candidates.push(id);
          }
          const withdrawn = await input.catalog.withdrawnProjectIds(scoped);
          const { local, absent } = await partitionCloudProjects(candidates, withdrawn, input.exists, input.recovering);
          return {
            local: local.map((id) => connectionFor(scoped, id, snapshot.grantIds?.[id])),
            absent: absent.map((id) => connectionFor(scoped, id, snapshot.grantIds?.[id])),
          };
        }),
      );
      return { local: grouped.flatMap(({ local }) => local), absent: grouped.flatMap(({ absent }) => absent) };
    },
  };
};
