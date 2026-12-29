import { setTimeout as wait } from "node:timers/promises";
import type { ProjectPlaceResult } from "pst-api-contracts";
import { accountScopedPath, projectMoveSchema, type TeamAccount } from "pst-sync-contracts";
import { AccountRequestError } from "./account-errors";
import { managerWorkbenchesSchema } from "./manager-account";
import { ManagerRequestDenied } from "./manager-client";
import type { createNativeManagerCall } from "./native-manager-call";
import type { DeviceLogin } from "./native-store";
import type { createProjectCopyStore } from "./project-copy-store";

type Copies = Pick<ReturnType<typeof createProjectCopyStore>, "teamProjects" | "forDevice" | "changePlace">;

const refusals: Record<number, string> = {
  403: "Only the team owner can add a project to the team",
  404: "This Cloud service cannot change where a project syncs yet",
  409: "This project is being deleted from Cloud, or it now syncs somewhere else",
  503: "This Cloud service cannot move projects that it already stores",
};

const unavailable = (error: unknown) =>
  error instanceof ManagerRequestDenied && refusals[error.status]
    ? new AccountRequestError(refusals[error.status])
    : error;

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

/** Puts a project on the person's own devices or in a team they own, whether or not Cloud stores it already. */
export const createProjectMover =
  (input: {
    current: () => Promise<DeviceLogin>;
    call: ReturnType<typeof createNativeManagerCall>;
    teams: (login: DeviceLogin) => Promise<TeamAccount[]>;
    copies: Copies;
    signal: AbortSignal;
    pollMs?: number;
    waitMs?: number;
  }) =>
  async (projectId: string, to?: string): Promise<ProjectPlaceResult> => {
    const login = await input.current();
    const accountId = to ?? login.accountId;
    const teams = await input.teams(login);
    const owns = (id: string) => teams.some((team) => team.accountId === id && team.role === "owner");
    if (to && !owns(to)) throw new AccountRequestError(refusals[403]);
    const place = (await input.copies.teamProjects()).find((row) => row.projectId === projectId);
    if (place && place.managerOrigin !== login.managerOrigin)
      throw new AccountRequestError("This project belongs to a different Cloud service");
    if (place && place.accountId !== accountId && !owns(place.accountId))
      throw new AccountRequestError("Only the owner of this project's team can move it");

    const team = accountId === login.accountId ? undefined : accountId;
    const request = (path: string, body?: unknown) =>
      input.call(accountScopedPath(path, team), body, login.token, undefined, login, true);
    const move = async () =>
      projectMoveSchema.parse(
        await request(`/v1/workbenches/${encodeURIComponent(projectId)}/move`, {}).catch((error) => {
          throw unavailable(error);
        }),
      );
    const deadline = Date.now() + (input.waitMs ?? 15_000);
    let { state } = await move();
    while (state === "moving" && Date.now() < deadline) {
      await wait(input.pollMs ?? 1000, undefined, { signal: input.signal });
      ({ state } = await move());
    }
    // The device keeps syncing in the old place and follows when Cloud has finished.
    if (state === "moving") return { state };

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
