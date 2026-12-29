import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TeamAccount } from "pst-sync-contracts";
import { ManagerRequestDenied } from "./manager-client";
import type { DeviceLogin } from "./native-store";
import { createProjectCopyStore } from "./project-copy-store";
import { createProjectFollower, createProjectMover } from "./project-place";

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
  const follow = await createProjectFollower(copies, login);
  // The personal list is read first, and the project has already left it.
  await copies.rememberRoster(personal, { ids: [], deletions: [], projectDeletion: true }, true);
  await follow("studio", { movedFrom: { plans: ["person"] }, grantIds: { plans: "grant" } });

  expect(await copies.teamProjects()).toEqual([{ projectId: "plans", accountId: "studio", managerOrigin }]);
  expect(await copies.forDevice(deviceId)).toEqual([{ ...inTeam("studio"), ...download }]);
  // The same access is already admitted, so unsent changes are not treated as a return from time away.
  expect(await copies.teamAdmissions(login)).toMatchObject([{ accountId: "studio", grantId: "grant" }]);

  const followBack = await createProjectFollower(copies, login);
  await followBack("person", { movedFrom: { plans: ["studio"] } });
  expect(await copies.teamProjects()).toEqual([]);
  expect(await copies.forDevice(deviceId)).toEqual([{ ...personal, ...download }]);
  expect(await copies.teamAdmissions(login)).toEqual([]);
});

test("a device follows only from the place where its own copy syncs", async () => {
  await copies.bindTeamProject({ projectId: "notes", accountId: "other", managerOrigin }, async () => true);
  const follow = await createProjectFollower(copies, login);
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
    prepare: async (projectId) => {
      prepared.push(projectId);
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
  const states = ["moving", "moving", "moved"];
  const { move, paths } = mover((path) =>
    path.includes("/move") ? { state: states.shift() } : [{ workbenchId: "plans", grantId: "grant" }],
  );
  expect(await move("plans", "studio")).toEqual({ state: "moved" });
  expect(paths).toEqual([
    ...Array(3).fill("/v1/workbenches/plans/move?accountId=studio"),
    "/v1/workbenches?accountId=studio",
  ]);
  expect(await copies.teamProjects()).toEqual([{ projectId: "plans", accountId: "studio", managerOrigin }]);
  expect(await copies.teamAdmissions(login)).toMatchObject([{ accountId: "studio", grantId: "grant" }]);
});

test("a move that takes longer keeps the project where it is until Cloud has finished", async () => {
  const { move } = mover(() => ({ state: "moving" }));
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
});

test("a project whose answer was lost stays known as this device's own project in the team", async () => {
  const lost = mover(() => {
    throw new ManagerRequestDenied(504);
  });
  await expect(lost.move("plans", "studio")).rejects.toThrow();
  expect(await copies.teamProjects()).toEqual([{ projectId: "plans", accountId: "studio", managerOrigin }]);

  // A project that syncs already keeps doing so, and follows once Cloud has moved it.
  await copies.rememberRoster(personal, { ids: ["journal"], deletions: [], projectDeletion: true }, true);
  await expect(lost.move("journal", "studio")).rejects.toThrow();
  expect(await copies.teamProjects()).toHaveLength(1);
});

test("a download keeps its chosen folder when a refresh follows the move before its request ends", async () => {
  await copies.rememberRoster(personal, { ids: ["plans"], deletions: [], projectDeletion: true }, true);
  await copies.write({ ...personal, ...download });
  const { move } = mover(async (path) => {
    if (!path.includes("/move")) return [];
    await (await createProjectFollower(copies, login))("studio", { movedFrom: { plans: ["person"] } });
    return { state: "moved" };
  });
  await move("plans", "studio");
  expect(await copies.forDevice(deviceId)).toEqual([{ ...inTeam("studio"), ...download }]);
});
