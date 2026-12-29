import { setTimeout as wait } from "node:timers/promises";
import type { ProjectPlaceResult } from "pst-api-contracts";
import { accountScopedPath, projectMoveSchema, type TeamAccount } from "pst-sync-contracts";
import { AccountRequestError } from "./account-errors";
import { managerWorkbenchesSchema } from "./manager-account";
import { ManagerRequestDenied } from "./manager-client";
import type { createNativeManagerCall } from "./native-manager-call";
import type { DeviceLogin } from "./native-store";
import type { createProjectCopyStore } from "./project-copy-store";

type Copies = Pick<
  ReturnType<typeof createProjectCopyStore>,
  "teamProjects" | "forDevice" | "changePlace" | "roster" | "bindTeamProject" | "releaseTeamProject"
>;

const ownerOnly = "Only the team owner can add a project to the team";
const noAccess = (team: boolean) => `Cloud access is not enabled for this ${team ? "team" : "account"} yet`;
const cannotMove = "This Cloud service cannot change where a project syncs yet";
/** Answers with which Cloud says that it did not take the project. Any other failure leaves that open. */
const refusals: Record<number, string> = {
  404: cannotMove,
  405: cannotMove,
  409: "This project is being deleted from Cloud, is still moving, or now syncs somewhere else",
  503: "This Cloud service cannot move projects that it already stores",
};

/**
 * Follows projects that changed place, for example from the person's own devices to a team. Cloud kept the data
 * and this device's part of it, so sync continues in the new place without treating the copy as an old one.
 */
export const createProjectFollower = async (copies: Copies, login: DeviceLogin) => {
  // Read first: the roster of the old place forgets a download that was running there.
  const held = await copies.forDevice(login.deviceId);
  return async (
    accountId: string,
    roster: { movedFrom?: Record<string, string[]>; grantIds?: Record<string, string> },
  ) => {
    const moved = Object.entries(roster.movedFrom ?? {});
    if (!moved.length) return;
    const places = new Map((await copies.teamProjects()).map((row) => [row.projectId, row]));
    for (const [projectId, earlier] of moved) {
      const place = places.get(projectId);
      if (place && place.managerOrigin !== login.managerOrigin) continue;
      const from = place?.accountId ?? login.accountId;
      if (from === accountId || !earlier.includes(from)) continue;
      await copies.changePlace(login, { projectId, from, to: accountId, grantId: roster.grantIds?.[projectId], held });
    }
  };
};

interface MoverInput {
  current: () => Promise<DeviceLogin>;
  call: ReturnType<typeof createNativeManagerCall>;
  teams: (login: DeviceLogin) => Promise<TeamAccount[]>;
  copies: Copies;
  signal: AbortSignal;
  /** Prepares the local project, once nothing on this device speaks against the move. */
  prepare: (projectId: string) => Promise<void>;
  pollMs?: number;
  waitMs?: number;
}

/** Everything that this device can check before it asks Cloud. */
const checkMove = async (input: MoverInput, projectId: string, to?: string) => {
  const login = await input.current();
  const teams = await input.teams(login);
  const owned = (id: string) => teams.find((team) => team.accountId === id && team.role === "owner");
  if (to && !owned(to)) throw new AccountRequestError(ownerOnly);
  if (to && !owned(to)?.features.relay) throw new AccountRequestError(noAccess(true));
  const place = (await input.copies.teamProjects()).find((row) => row.projectId === projectId);
  if (place && place.managerOrigin !== login.managerOrigin)
    throw new AccountRequestError("This project belongs to a different Cloud service");
  const accountId = to ?? login.accountId;
  if (place && place.accountId !== accountId && !owned(place.accountId))
    throw new AccountRequestError("Only the owner of this project's team can move it");
  return { login, accountId, team: accountId === login.accountId ? undefined : accountId, place };
};

/**
 * Cloud can take a project whose answer never arrives. This device then finds it in the team's list, and must know
 * it as its own project there. A project that syncs already follows from its earlier place instead.
 */
const claimForTeam = async (
  { copies }: MoverInput,
  projectId: string,
  { login, team, place }: Awaited<ReturnType<typeof checkMove>>,
) => {
  if (!team || place || (await copies.roster(login))?.ids.includes(projectId)) return async () => {};
  const claim = { projectId, accountId: team, managerOrigin: login.managerOrigin };
  await copies.bindTeamProject(claim, async () => true);
  return () => copies.releaseTeamProject(claim);
};

/** Puts a project on the person's own devices or in a team they own, whether or not Cloud stores it already. */
export const createProjectMover =
  (input: MoverInput) =>
  async (projectId: string, to?: string): Promise<ProjectPlaceResult> => {
    const checked = await checkMove(input, projectId, to);
    const { login, accountId, team, place } = checked;
    await input.prepare(projectId);
    const release = await claimForTeam(input, projectId, checked);
    const request = (path: string, body?: unknown) =>
      input.call(accountScopedPath(path, team), body, login.token, undefined, login, true);
    const move = async () =>
      projectMoveSchema.parse(
        await request(`/v1/workbenches/${encodeURIComponent(projectId)}/move`, {}).catch(async (error) => {
          if (!(error instanceof ManagerRequestDenied)) throw error;
          const refusal = error.status === 403 ? noAccess(Boolean(team)) : refusals[error.status];
          if (!refusal) throw error;
          await release();
          throw new AccountRequestError(refusal);
        }),
      );
    const deadline = Date.now() + (input.waitMs ?? 15_000);
    let { state } = await move();
    while (state === "moving" && Date.now() < deadline) {
      await wait(input.pollMs ?? 1000, undefined, { signal: input.signal });
      ({ state } = await move());
    }
    // The device keeps syncing in the old place and follows when Cloud has finished.
    if (state === "moving") {
      await release();
      return { state };
    }

    // Without this read the project still syncs; the device then settles it like a new grant.
    const grantId = await request("/v1/workbenches")
      .then((rows) => managerWorkbenchesSchema.parse(rows).find((row) => row.workbenchId === projectId)?.grantId)
      .catch(() => undefined);
    await input.copies.changePlace(login, {
      projectId,
      from: place?.accountId ?? login.accountId,
      to: accountId,
      grantId,
    });
    return { state };
  };
