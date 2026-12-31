import { setTimeout as wait } from "node:timers/promises";
import type { ProjectPlaceResult } from "pst-api-contracts";
import { accountScopedPath, projectMoveSchema, type TeamAccount } from "pst-sync-contracts";
import { AccountRequestError } from "./account-errors";
import { managerWorkbenchesSchema } from "./manager-account";
import { ManagerRequestDenied } from "./manager-client";
import { type DeviceReadIdentity, matchesDeviceAccount } from "./native-device-read";
import type { createNativeManagerCall } from "./native-manager-call";
import type { DeviceLogin } from "./native-store";
import type { createProjectCopyStore } from "./project-copy-store";
import type { createTeamClaimStore } from "./team-claim-store";

type Copies = Pick<ReturnType<typeof createProjectCopyStore>, "teamProjects" | "changePlace">;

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
export const createProjectFollower =
  (copies: Copies, login: DeviceLogin) =>
  async (accountId: string, roster: { movedFrom?: Record<string, string[]>; grantIds?: Record<string, string> }) => {
    const moved = Object.entries(roster.movedFrom ?? {});
    if (!moved.length) return;
    const places = new Map((await copies.teamProjects()).map((row) => [row.projectId, row]));
    for (const [projectId, earlier] of moved) {
      const place = places.get(projectId);
      if (place && place.managerOrigin !== login.managerOrigin) continue;
      const from = place?.accountId ?? login.accountId;
      if (from === accountId || !earlier.includes(from)) continue;
      await copies.changePlace(login, { projectId, from, to: accountId, grantId: roster.grantIds?.[projectId] });
    }
  };

interface MoverInput {
  current: () => Promise<DeviceLogin>;
  call: ReturnType<typeof createNativeManagerCall>;
  teams: (login: DeviceLogin) => Promise<TeamAccount[]>;
  copies: Copies;
  claims: Pick<ReturnType<typeof createTeamClaimStore>, "claim" | "withdraw">;
  signal: AbortSignal;
  /** Prepares the local project, once nothing on this device speaks against the move. Returns how to undo it. */
  prepare: (projectId: string) => Promise<() => Promise<void>>;
  pollMs?: number;
  waitMs?: number;
}

/** Everything that this device can check before it asks Cloud. */
const checkMove = async (input: MoverInput, projectId: string, to?: string, expected?: DeviceReadIdentity) => {
  // Every request of the move uses this login, so this is the one to compare with the account that was asked for.
  const login = await input.current();
  if (expected && !matchesDeviceAccount(login, expected))
    throw new AccountRequestError("The signed-in account changed");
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

/** Puts a project on the person's own devices or in a team they own, whether or not Cloud stores it already. */
export const createProjectMover =
  (input: MoverInput) =>
  async (projectId: string, to?: string, expected?: DeviceReadIdentity): Promise<ProjectPlaceResult> => {
    const { login, accountId, team, place } = await checkMove(input, projectId, to, expected);
    const undo = await input.prepare(projectId);
    if (team) await input.claims.claim({ projectId, accountId: team, managerOrigin: login.managerOrigin });
    const request = (path: string, body?: unknown) =>
      input.call(accountScopedPath(path, team), body, login.token, undefined, login, true);
    const move = async () =>
      projectMoveSchema.parse(
        await request(`/v1/workbenches/${encodeURIComponent(projectId)}/move`, {}).catch(async (error) => {
          if (!(error instanceof ManagerRequestDenied)) throw error;
          const refusal = error.status === 403 ? noAccess(Boolean(team)) : refusals[error.status];
          if (!refusal) throw error;
          // A refusal for another place says nothing about a team that was asked before.
          if (team) await input.claims.withdraw(projectId, team);
          await undo();
          throw new AccountRequestError(refusal);
        }),
      );
    const deadline = Date.now() + (input.waitMs ?? 15_000);
    const arrived = () =>
      request("/v1/workbenches")
        .then((rows) => managerWorkbenchesSchema.parse(rows).find((row) => row.workbenchId === projectId))
        .catch(() => undefined);
    const { state } = await move();
    // Asking to move again could undo what the person chose on another device meanwhile, so this only looks.
    let project = await arrived();
    while (state === "moving" && !project && Date.now() < deadline) {
      await wait(input.pollMs ?? 1000, undefined, { signal: input.signal });
      project = await arrived();
    }
    // The device keeps syncing in the old place and follows when Cloud has finished.
    if (state === "moving" && !project) return { state };

    await input.copies.changePlace(login, {
      projectId,
      from: place?.accountId ?? login.accountId,
      to: accountId,
      // Without it the project still syncs; the device then settles it like a new grant.
      grantId: project?.grantId,
    });
    await input.claims.withdraw(projectId);
    return { state: "moved" };
  };
