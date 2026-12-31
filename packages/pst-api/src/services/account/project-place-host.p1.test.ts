import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createNativeAccount } from "./native-account";
import { createAccountHostFixture } from "./native-host.fixture";
import { createNativeStore } from "./native-store";
import { createProjectCopyStore } from "./project-copy-store";

type Roster = { workbenchId: string; grantId?: string; movedFrom?: string[] }[];

let root: string;
let host: Awaited<ReturnType<typeof createAccountHostFixture>>;
let service: ReturnType<typeof Bun.serve>;
let rosters: Record<string, Roster>;
let unreadable: string[];
let projectMoves: { workbenchId: string; toAccountId: string }[] | undefined;
let pausedProjects: Record<string, string[]>;
let move: (projectId: string) => Response;
let enroll: (url: URL) => Response | undefined;
let deviceId: string;
let teams: { accountId: string; name: string; role: "owner" | "member"; features: { relay: boolean } }[];

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "project-place-host-"));
  rosters = { person: [], studio: [] };
  teams = [{ accountId: "studio", name: "Studio", role: "owner", features: { relay: true } }];
  unreadable = [];
  projectMoves = undefined;
  pausedProjects = {};
  move = () => Response.json({ state: "moved" });
  enroll = () => undefined;
  service = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const url = new URL(request.url);
      const { pathname, searchParams } = url;
      const accountId = searchParams.get("accountId") ?? "person";
      if (unreadable.includes(pathname) || unreadable.includes(accountId)) return new Response("", { status: 502 });
      const project = /^\/v1\/workbenches\/([^/]+)\/move$/.exec(pathname)?.[1];
      if (project) return move(project);
      const enrolled = request.method === "POST" && pathname.startsWith("/v1/workbenches/") && enroll(url);
      if (enrolled) return enrolled;
      const answers: Record<string, unknown> = {
        "/v1/teams": teams,
        "/v1/account": {
          features: { relay: true },
          projectDeletion: true,
          projectMoves,
          pausedProjects: pausedProjects[accountId],
        },
        "/v1/project-deletions": [],
        "/v1/workbenches": rosters[accountId],
      };
      return Response.json(answers[pathname] ?? { ok: true });
    },
  });
  host = await createAccountHostFixture(root);
  deviceId = (await host.deps.environmentService.get()).environmentId;
  const origin = service.url.origin;
  await createNativeStore(host.file).save({
    accountId: "person",
    deviceId,
    token: "device-credential-fixture-only",
    managerOrigin: origin,
    relayOrigin: origin,
  });
  await host.account.refresh();
});
afterEach(async () => {
  await host.close();
  await service.stop(true);
  await rm(root, { recursive: true, force: true });
});

test("a project that Cloud took without an answer syncs in the team at the next refresh", async () => {
  const { id } = await host.projects.create({ name: "Plans" });
  move = (workbenchId) => {
    rosters.studio = [{ workbenchId, grantId: "grant" }];
    return new Response("", { status: 504 });
  };
  await expect(host.account.moveProject(id, "studio")).rejects.toThrow();
  await host.account.refresh();
  expect((await host.account.status()).teamProjects).toEqual({ [id]: "studio" });
  expect(host.synced()).toMatchObject([{ accountId: "studio", workbenchId: id }]);
});

test("a later choice counts more than a share whose answer was lost", async () => {
  const { id } = await host.projects.create({ name: "Plans" });
  const lost = () => new Response("", { status: 504 });
  move = lost;
  await expect(host.account.moveProject(id, "studio")).rejects.toThrow();
  // Cloud took the project, and then refuses the person's next choice.
  move = () => new Response("", { status: 503 });
  await expect(host.account.moveProject(id)).rejects.toThrow("cannot move projects");
  rosters.studio = [{ workbenchId: id, grantId: "grant" }];
  await host.account.refresh();
  expect(host.synced()).toMatchObject([{ accountId: "studio" }]);

  const other = await host.projects.create({ name: "Notes" });
  move = lost;
  await expect(host.account.moveProject(other.id, "studio")).rejects.toThrow();
  await host.account.stopProjectSync(other.id);
  rosters.studio.push({ workbenchId: other.id, grantId: "grant" });
  await host.account.refresh();
  expect(host.synced().map(({ workbenchId }) => workbenchId)).toEqual([id]);
});

test("a project that is still moving keeps syncing when the person wants it only here", async () => {
  const { id } = await host.projects.create({ name: "Plans" });
  await host.account.moveProject(id);
  rosters.person = [{ workbenchId: id }];
  await host.account.refresh();
  enroll = ({ pathname }) => (pathname.endsWith("/remove") ? new Response("", { status: 409 }) : undefined);
  await expect(host.account.stopProjectSync(id)).rejects.toThrow("still moving to another place");
  await host.account.refresh();
  expect(host.synced()).toMatchObject([{ accountId: "person", workbenchId: id }]);
});

test("a team that refuses a project leaves it with the team that took it without an answer", async () => {
  teams.push({ accountId: "design", name: "Design", role: "owner", features: { relay: true } });
  rosters.design = [];
  const { id } = await host.projects.create({ name: "Plans" });
  move = () => new Response("", { status: 504 });
  await expect(host.account.moveProject(id, "studio")).rejects.toThrow();
  move = () => new Response("", { status: 503 });
  await expect(host.account.moveProject(id, "design")).rejects.toThrow("cannot move projects");
  rosters.studio = [{ workbenchId: id, grantId: "grant" }];
  await host.account.refresh();
  expect(host.synced()).toMatchObject([{ accountId: "studio", workbenchId: id }]);
});

test("stopping sync also ends a share whose answer was lost, when the team has the project already", async () => {
  const { id } = await host.projects.create({ name: "Plans" });
  move = () => new Response("", { status: 504 });
  await expect(host.account.moveProject(id, "studio")).rejects.toThrow();
  rosters.studio = [{ workbenchId: id, grantId: "grant" }];
  await host.account.stopProjectSync(id);
  await host.account.refresh();
  expect(host.synced()).toEqual([]);
});

test("a share that failed leaves the project local, also when Cloud did not say why", async () => {
  const { id } = await host.projects.create({ name: "Plans" });
  await expect(host.account.canApproveSession(id, true)).resolves.toBe(true);
  move = () => new Response("", { status: 500 });
  await expect(host.account.moveProject(id, "studio")).rejects.toThrow();
  await host.account.refresh();
  expect((await host.account.status()).teamProjectOwners ?? {}).toEqual({});
  await expect(host.account.canApproveSession(id, true)).resolves.toBe(true);

  // Choosing the person's own devices afterwards must not put the project in the team.
  let enrolled: string | null = "nothing asked";
  enroll = (url) => {
    enrolled = url.searchParams.get("accountId");
    return undefined;
  };
  await host.account.syncProject(id);
  expect(enrolled).toBeNull();
});

test("a refused move leaves the local project and its private data as they were", async () => {
  const { id } = await host.projects.create({ name: "Plans" });
  await host.account.registerLocalProject(id);
  move = () => new Response("", { status: 405 });
  for (const [team, reason] of [
    ["somebody-elses-team", "Only the team owner"],
    ["studio", "cannot change where a project syncs"],
  ] as const) {
    await expect(host.account.moveProject(id, team)).rejects.toThrow(reason);
    expect(await host.account.localProjectIds()).toEqual([id]);
    // Reading fails once a project is on its way to Cloud.
    await host.account.privateData.storage(id, "notes").read("draft");
  }
});

test.each([["/v1/teams"], ["studio"]])("a moved project keeps syncing while %s cannot be read", async (address) => {
  const { id } = await host.projects.create({ name: "Plans" });
  rosters.person = [{ workbenchId: id }];
  await host.account.refresh();
  const copies = createProjectCopyStore(host.file);
  const managerOrigin = service.url.origin;
  const choice = { projectId: id, name: "Plans", phase: "downloading", folder: "/work/plans" } as const;
  await copies.write({ managerOrigin, accountId: "person", deviceId, ...choice });

  rosters = { person: [], studio: [{ workbenchId: id, grantId: "grant", movedFrom: ["person"] }] };
  unreadable = [address];
  for (const _ of [1, 2]) {
    await host.account.refresh();
    expect(host.synced()).toMatchObject([{ accountId: "person", workbenchId: id }]);
  }
  unreadable = [];
  await host.account.refresh();
  expect(host.synced()).toMatchObject([{ accountId: "studio", workbenchId: id }]);
  expect(await copies.forDevice(deviceId)).toMatchObject([{ accountId: "studio", ...choice }]);

  // A project that left both places stops here.
  rosters = { person: [], studio: [] };
  await host.account.refresh();
  expect(host.synced()).toEqual([]);
});

test("asking for new projects brings those of a new team and of a team that was here already", async () => {
  const listed = async () => {
    await host.account.listTeams(undefined, true);
    return (await host.account.status()).teamProjects;
  };
  teams.push({ accountId: "guests", name: "Guests", role: "member", features: { relay: true } });
  rosters.guests = [{ workbenchId: "shared", grantId: "grant" }];
  expect(await listed()).toEqual({ shared: "guests" });
  rosters.guests.push({ workbenchId: "second", grantId: "second-grant" });
  await host.account.listTeams();
  expect((await host.account.status()).teamProjects).toEqual({ shared: "guests" });
  expect(await listed()).toEqual({ shared: "guests", second: "guests" });

  for (const failing of ["studio", "/v1/workbenches"]) {
    unreadable = [failing];
    await expect(host.account.listTeams(undefined, true)).rejects.toThrow("Could not get the newest projects");
  }
  unreadable = [];
  expect(await host.account.listTeams(undefined, true)).toHaveLength(2);
});

test("a shared project is known to be a team's before that team has answered", async () => {
  const { id } = await host.projects.create({ name: "Plans" });
  await host.account.moveProject(id, "studio");
  rosters.studio = [{ workbenchId: id, grantId: "grant" }];
  await host.account.refresh();
  expect((await host.account.status()).teamProjectsLoaded).toBeUndefined();

  unreadable = ["studio"];
  const restarted = createNativeAccount({
    file: host.file,
    environment: host.deps.environmentService,
    projects: host.projects,
  });
  await restarted.refresh();
  expect(await restarted.status()).toMatchObject({
    cloudProjectsLoaded: true,
    teamProjects: {},
    teamProjectOwners: { [id]: "studio" },
    teamProjectsLoaded: false,
  });
  unreadable = [];
  await restarted.refresh();
  const status = await restarted.status();
  expect(status.teamProjects).toEqual({ [id]: "studio" });
  expect(status.teamProjectsLoaded).toBeUndefined();
  await restarted.close();
});

test("a move that Cloud finishes later is known until it ends, whichever device asked for it", async () => {
  const { id } = await host.projects.create({ name: "Plans" });
  rosters.person = [{ workbenchId: id }];
  projectMoves = [{ workbenchId: id, toAccountId: "studio" }];
  await host.account.refresh();
  expect(await host.account.status()).toMatchObject({ cloudProjects: [id], movingProjects: { [id]: "studio" } });

  rosters = { person: [], studio: [{ workbenchId: id, grantId: "grant", movedFrom: ["person"] }] };
  projectMoves = undefined;
  await host.account.refresh();
  const status = await host.account.status();
  expect(status.teamProjects).toEqual({ [id]: "studio" });
  expect(status.movingProjects).toBeUndefined();
});

test("projects without Cloud access are known as paused in their place", async () => {
  pausedProjects = { person: ["notes"], studio: ["plans"] };
  await host.account.refresh();
  expect(await host.account.status()).toMatchObject({
    cloudProjects: [],
    teamProjects: {},
    pausedProjects: { notes: "person", plans: "studio" },
  });
  pausedProjects = {};
  await host.account.refresh();
  expect((await host.account.status()).pausedProjects).toBeUndefined();
});

test("a project does not move to the account of another person who signed in meanwhile", async () => {
  const { id } = await host.projects.create({ name: "Plans" });
  const asked: string[] = [];
  move = (projectId) => {
    asked.push(projectId);
    return Response.json({ state: "moved" });
  };
  const expected = { accountId: "somebody-else", managerOrigin: service.url.origin };
  await expect(host.account.moveProject(id, undefined, expected)).rejects.toThrow("The signed-in account changed");
  expect(asked).toEqual([]);
  await host.account.moveProject(id, undefined, { ...expected, accountId: "person" });
  expect(asked).toEqual([id]);

  // The sign-in changes after the request arrived.
  const store = createNativeStore(host.file);
  const login = (await store.read())!;
  const { get } = host.projects;
  host.projects.get = async (projectId) => {
    await store.save({ ...login, accountId: "somebody-else" });
    return get(projectId);
  };
  await expect(host.account.moveProject(id, undefined, { ...expected, accountId: "person" })).rejects.toThrow(
    "The signed-in account changed",
  );
  expect(asked).toEqual([id]);
});

test("a project that is only in Cloud stays in the list while it is paused", async () => {
  const copy = { managerOrigin: service.url.origin, accountId: "person", deviceId, projectId: "notes", name: "Notes" };
  await createProjectCopyStore(host.file).write({ ...copy, phase: "cloud-only" });
  pausedProjects = { person: ["notes"] };
  await host.account.refresh();
  expect((await host.account.catalogProjects()).projects).toMatchObject([
    { id: "notes", name: "Notes", presence: "cloud-only", actions: { download: false, deleteCloud: false } },
  ]);
});
