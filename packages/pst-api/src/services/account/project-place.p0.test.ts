import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TeamAccount } from "pst-sync-contracts";
import { ManagerRequestDenied } from "./manager-client";
import type { DeviceLogin } from "./native-store";
import { createProjectCopyStore } from "./project-copy-store";
import { createProjectFollower, createProjectMover } from "./project-place";
import { createTeamClaimStore } from "./team-claim-store";

const login: DeviceLogin = {
  managerOrigin: "https://manager.fixture.test",
  relayOrigin: "https://relay.fixture.test",
  accountId: "person",
  deviceId: "laptop",
  token: "device-credential-fixture-only",
};
const { managerOrigin, deviceId } = login;
const personal = { managerOrigin, deviceId, accountId: "person" };
const inTeam = (accountId: string) => ({ managerOrigin, deviceId, accountId, userId: "person" });
const download = { projectId: "plans", name: "Plans", phase: "downloading", folder: "/work/plans" } as const;

let root: string;
let copies: ReturnType<typeof createProjectCopyStore>;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "project-place-"));
  copies = createProjectCopyStore(join(root, "account.json"));
});
afterEach(() => rm(root, { recursive: true, force: true }));

test("another device follows a project into a team, and back, without losing its running download", async () => {
  await copies.rememberRoster(personal, { ids: ["plans"], deletions: [], projectDeletion: true }, true);
  await copies.write({ ...personal, ...download });
  const follow = createProjectFollower(copies, login);
  // The personal list is read first, and the project has already left it.
  await copies.rememberRoster(personal, { ids: [], deletions: [], projectDeletion: true }, true);
  await follow("studio", { movedFrom: { plans: ["person"] }, grantIds: { plans: "grant" } });

  expect(await copies.teamProjects()).toEqual([{ projectId: "plans", accountId: "studio", managerOrigin }]);
  expect(await copies.forDevice(deviceId)).toEqual([{ ...inTeam("studio"), ...download }]);
  // The same access is already admitted, so unsent changes are not treated as a return from time away.
  expect(await copies.teamAdmissions(login)).toMatchObject([{ accountId: "studio", grantId: "grant" }]);

  const followBack = createProjectFollower(copies, login);
  await followBack("person", { movedFrom: { plans: ["studio"] } });
  expect(await copies.teamProjects()).toEqual([]);
  expect(await copies.forDevice(deviceId)).toEqual([{ ...personal, ...download }]);
  expect(await copies.teamAdmissions(login)).toEqual([]);
});

test("a download that left the personal list keeps its newest folder until its new place is read, also after a restart", async () => {
  const listed = (ids: string[]) =>
    copies.rememberRoster(personal, { ids, deletions: [], projectDeletion: true }, true);
  await listed(["plans"]);
  await copies.write({ ...personal, ...download });
  await copies.write({ ...personal, ...download, folder: "/work/newer" });
  await listed([]);
  expect(await copies.forDevice(deviceId)).toEqual([]);
  const move = { movedFrom: { plans: ["person"] } };
  // Someone else who signs in here has no say in this.
  await copies.forgetDeparted({ ...personal, accountId: "somebody-else" });
  const restarted = createProjectCopyStore(join(root, "account.json"));
  await createProjectFollower(restarted, login)("studio", move);
  expect(await copies.forDevice(deviceId)).toEqual([{ ...inTeam("studio"), ...download, folder: "/work/newer" }]);

  // A project that no team has was taken out of Cloud. Its choice must not come back with a later move.
  await createProjectFollower(copies, login)("person", { movedFrom: { plans: ["studio"] } });
  await listed(["plans"]);
  await listed([]);
  await copies.forgetDeparted(personal);
  await createProjectFollower(copies, login)("studio", move);
  expect(await copies.forDevice(deviceId)).toEqual([]);
});

test("a download continues when its project comes back before the other place was read", async () => {
  const listed = (ids: string[]) =>
    copies.rememberRoster(personal, { ids, deletions: [], projectDeletion: true }, true);
  await listed(["plans"]);
  await copies.write({ ...personal, ...download });
  await listed([]);
  await listed(["plans"]);
  expect(await copies.forDevice(deviceId)).toEqual([{ ...personal, ...download }]);
});

test("a project that moves while its files are removed ends as removed in its new place", async () => {
  const removing = { ...personal, projectId: "plans", name: "Plans", phase: "removing" } as const;
  await copies.write(removing);
  await createProjectFollower(copies, login)("studio", { movedFrom: { plans: ["person"] } });
  await copies.finishRemoval(removing);
  expect(await copies.forDevice(deviceId)).toEqual([
    { ...inTeam("studio"), projectId: "plans", name: "Plans", phase: "cloud-only" },
  ]);
});

test("a device follows only from the place where its own copy syncs", async () => {
  await copies.bindTeamProject({ projectId: "notes", accountId: "other", managerOrigin }, async () => true);
  const follow = createProjectFollower(copies, login);
  await follow("studio", { movedFrom: { notes: ["person"], colleague: ["somebody-else"] } });
  expect(await copies.teamProjects()).toEqual([{ projectId: "notes", accountId: "other", managerOrigin }]);
  await follow("studio", { movedFrom: { notes: ["person", "other"] } });
  expect(await copies.teamProjects()).toEqual([{ projectId: "notes", accountId: "studio", managerOrigin }]);
});

const team = (accountId: string, role: TeamAccount["role"]): TeamAccount => ({
  accountId,
  name: accountId,
  role,
  features: { relay: true },
});
const mover = (answer: (path: string) => unknown) => {
  const paths: string[] = [];
  const prepared: string[] = [];
  const move = createProjectMover({
    current: async () => login,
    teams: async () => [
      team("studio", "owner"),
      team("client", "member"),
      { ...team("waiting", "owner"), features: { relay: false } },
    ],
    copies,
    claims: createTeamClaimStore(join(root, "account.json")),
    prepare: async (projectId) => {
      prepared.push(projectId);
      return async () => void prepared.pop();
    },
    signal: new AbortController().signal,
    pollMs: 1,
    waitMs: 200,
    call: async (path) => {
      paths.push(path);
      return answer(path);
    },
  });
  return { move, paths, prepared };
};

test("sharing a project waits for Cloud and then syncs it in the team", async () => {
  let reads = 0;
  const { move, paths } = mover((path) => {
    if (path.includes("/move")) return { state: "moving" };
    return ++reads < 3 ? [] : [{ workbenchId: "plans", grantId: "grant" }];
  });
  expect(await move("plans", "studio")).toEqual({ state: "moved" });
  // It asks to move only once. Asking again could undo a newer choice from another device.
  expect(paths).toEqual([
    "/v1/workbenches/plans/move?accountId=studio",
    ...Array(3).fill("/v1/workbenches?accountId=studio"),
  ]);
  expect(await copies.teamProjects()).toEqual([{ projectId: "plans", accountId: "studio", managerOrigin }]);
  expect(await copies.teamAdmissions(login)).toMatchObject([{ accountId: "studio", grantId: "grant" }]);
});

test("a move that takes longer keeps the project where it is until Cloud has finished", async () => {
  const { move } = mover((path) => (path.includes("/move") ? { state: "moving" } : []));
  expect(await move("plans", "studio")).toEqual({ state: "moving" });
  expect(await copies.teamProjects()).toEqual([]);
});

test("only an owner can move a team's project, and a refusal says why", async () => {
  await copies.bindTeamProject({ projectId: "brief", accountId: "client", managerOrigin }, async () => true);
  let status = 503;
  const { move, paths, prepared } = mover(() => {
    throw new ManagerRequestDenied(status);
  });
  await expect(move("brief")).rejects.toThrow("Only the owner of this project's team can move it");
  await expect(move("plans", "client")).rejects.toThrow("Only the team owner can add a project to the team");
  await expect(move("plans", "waiting")).rejects.toThrow("Cloud access is not enabled for this team yet");
  // Nothing was asked of Cloud, so the project on this device stays as it was.
  expect([paths, prepared]).toEqual([[], []]);
  await expect(move("plans", "studio")).rejects.toThrow("cannot move projects that it already stores");
  // An older service knows the address of a project, but not that it can move.
  for (status of [404, 405])
    await expect(move("plans", "studio")).rejects.toThrow("cannot change where a project syncs");
  status = 403;
  await expect(move("plans")).rejects.toThrow("Cloud access is not enabled for this account yet");
  expect(await copies.teamProjects()).toHaveLength(1);
  // A clear refusal undoes the preparation too.
  expect(prepared).toEqual([]);
});

test("a download keeps its chosen folder when a refresh follows the move before its request ends", async () => {
  await copies.rememberRoster(personal, { ids: ["plans"], deletions: [], projectDeletion: true }, true);
  await copies.write({ ...personal, ...download });
  const { move } = mover(async (path) => {
    if (!path.includes("/move")) return [];
    await createProjectFollower(copies, login)("studio", { movedFrom: { plans: ["person"] } });
    return { state: "moved" };
  });
  await move("plans", "studio");
  expect(await copies.forDevice(deviceId)).toEqual([{ ...inTeam("studio"), ...download }]);
});
