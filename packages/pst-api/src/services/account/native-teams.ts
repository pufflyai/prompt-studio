import type { CreateTeamOptions } from "pst-api-contracts";
import { accountScopedPath, type TeamAccount, teamAccountSchema } from "pst-sync-contracts";
import { z } from "zod";
import type { RelayWorkbench } from "../relay/runtime";
import { ManagerRequestDenied, managerRequest } from "./manager-client";
import { AccountRequestError } from "./native-account";
import { type DeviceReadIdentity, matchesDeviceAccount } from "./native-device-read";
import type { createNativeManagerCall } from "./native-manager-call";
import { type DeviceLogin, type ScopedDeviceLogin, scopeDeviceLogin } from "./native-store";
import type { createProjectCopyStore } from "./project-copy-store";
import { createProjectFollower } from "./project-place";
import { createTeamClaimStore } from "./team-claim-store";

type Project = { id: string; name: string };
export const createNativeTeams = (input: {
  file: string;
  sealPrivateData: (projectId: string) => Promise<unknown>;
  current: () => Promise<DeviceLogin>;
  call: ReturnType<typeof createNativeManagerCall>;
  copies: ReturnType<typeof createProjectCopyStore>;
  refresh: () => Promise<void>;
  /** Whether the last refresh read every team. A refresh does not fail when Cloud is away. */
  teamsRead: (login: DeviceLogin) => boolean;
  personalProjects: (login: DeviceLogin) => Promise<string[] | undefined>;
  projects: { get: (id: string) => Promise<Project | null> };
}) => {
  const claims = createTeamClaimStore(input.file);
  const read = async (login: DeviceLogin, signal?: AbortSignal): Promise<TeamAccount[]> => {
    try {
      return z
        .array(teamAccountSchema)
        .parse(await managerRequest(login.managerOrigin, "/v1/teams", login.token, undefined, signal));
    } catch (error) {
      if (error instanceof ManagerRequestDenied && error.status === 404) return [];
      throw error;
    }
  };

  const owner = async (login: DeviceLogin, projectId: string): Promise<ScopedDeviceLogin> => {
    const binding = (await input.copies.teamProjects()).find((project) => project.projectId === projectId);
    if (!binding) return login;
    if (binding.managerOrigin !== login.managerOrigin)
      throw new AccountRequestError("This project belongs to a different Cloud service");
    return scopeDeviceLogin(login, binding.accountId);
  };

  const acceptDiscovery = async (login: DeviceLogin, connection: RelayWorkbench) => {
    const { accountId, workbenchId: projectId, managerOrigin } = connection;
    const inTeam = (await input.copies.teamProjects()).some((row) => row.projectId === projectId);
    if (accountId === login.accountId) return !inTeam;
    // The personal list can be older than a move into the team that this device already followed.
    if (!inTeam && (await input.personalProjects(login))?.includes(projectId)) return false;
    const binding = { accountId, managerOrigin, projectId };
    return input.copies.bindTeamProject(
      binding,
      // A project that is here already is only the team's when this device gave it to that team.
      async () => !(await input.projects.get(projectId)) || (await claims.has(binding)),
    );
  };

  const prepareProject = async (accountId: string) => {
    const login = await input.current();
    const team = (await read(login)).find((row) => row.accountId === accountId);
    if (team?.role !== "owner" || !team.features.relay)
      throw new AccountRequestError("Select a team you own with Cloud early access");
    const matches = async (projectId: string) => (await owner(login, projectId)).accountId === accountId;
    const sync = async (projectId: string) => {
      await input.sealPrivateData(projectId);
      await input.call(
        accountScopedPath(`/v1/workbenches/${encodeURIComponent(projectId)}`, accountId),
        {},
        login.token,
        undefined,
        login,
        true,
      );
      await input.refresh();
    };
    return {
      matches,
      /** Another team has this project. Opening its folder must not take it away from the people there. */
      inAnotherTeam: async (projectId: string) =>
        (await input.copies.teamProjects()).some((row) => row.projectId === projectId && row.accountId !== accountId),
      async reserve(projectId: string) {
        await input.sealPrivateData(projectId);
        if (
          !(await input.copies.bindTeamProject(
            { accountId, managerOrigin: login.managerOrigin, projectId },
            async () => true,
          ))
        )
          throw new AccountRequestError("This project already belongs to another Cloud account");
      },
      sync,
    };
  };

  return {
    read,
    owner,
    follower: (login: DeviceLogin) => createProjectFollower(input.copies, login),
    acceptDiscovery,
    /** Every team was read, so a download that left the personal list and is in none of them has ended. */
    forgetDeparted: (login: DeviceLogin) => input.copies.forgetDeparted(login.deviceId),
    prepareProject,
    async localProjectNames(managerOrigin: string, accountId: string) {
      const rows = (await input.copies.teamProjects()).filter(
        (row) => row.managerOrigin === managerOrigin && row.accountId === accountId,
      );
      const projects = await Promise.all(rows.map(({ projectId }) => input.projects.get(projectId)));
      return new Map(projects.flatMap((project) => (project ? [[project.id, project.name]] : [])));
    },
    /** `refresh` also finds projects that a team got since the last scheduled refresh. */
    async list(signal?: AbortSignal, refresh = false) {
      const login = await input.current();
      const teams = await read(login, signal);
      if ((await input.current()).token !== login.token) throw new AccountRequestError("The signed-in account changed");
      if (refresh) {
        await input.refresh();
        if (!input.teamsRead(login)) throw new AccountRequestError("Could not get the newest projects of your teams");
      }
      return teams;
    },
    async create(name: string, expected?: DeviceReadIdentity, options?: CreateTeamOptions) {
      const login = await input.current();
      if (expected && !matchesDeviceAccount(login, expected))
        throw new AccountRequestError("The signed-in account changed");
      const team = teamAccountSchema.parse(
        await input.call(
          "/v1/teams",
          { name, ...(options?.membersOpenAllProjects && options) },
          login.token,
          undefined,
          login,
        ),
      );
      await input.refresh();
      const current = await input.current();
      if (current.token !== login.token || !matchesDeviceAccount(current, login))
        throw new AccountRequestError("The signed-in account changed");
      return team;
    },
  };
};
