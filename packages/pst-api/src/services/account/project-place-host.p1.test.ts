import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAccountHostFixture } from "./native-host.fixture";
import { createNativeStore } from "./native-store";
import { createProjectCopyStore } from "./project-copy-store";

type Roster = { workbenchId: string; grantId?: string; movedFrom?: string[] }[];

let root: string;
let host: Awaited<ReturnType<typeof createAccountHostFixture>>;
let service: ReturnType<typeof Bun.serve>;
let rosters: Record<string, Roster>;
let unreadable: string[];
let move: (projectId: string) => Response;
let deviceId: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "project-place-host-"));
  rosters = { person: [], studio: [] };
  unreadable = [];
  move = () => Response.json({ state: "moved" });
  service = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const { pathname, searchParams } = new URL(request.url);
      const accountId = searchParams.get("accountId") ?? "person";
      if (unreadable.includes(pathname) || unreadable.includes(accountId)) return new Response("", { status: 502 });
      const project = /^\/v1\/workbenches\/([^/]+)\/move$/.exec(pathname)?.[1];
      if (project) return move(project);
      const answers: Record<string, unknown> = {
        "/v1/teams": [{ accountId: "studio", name: "Studio", role: "owner", features: { relay: true } }],
        "/v1/account": { features: { relay: true }, projectDeletion: true },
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

test("a move that this device refuses leaves the local project and its private data as they were", async () => {
  const { id } = await host.projects.create({ name: "Plans" });
  await host.account.registerLocalProject(id);
  const privateData = host.account.privateData.storage(id, "notes");
  await expect(host.account.moveProject(id, "somebody-elses-team")).rejects.toThrow("Only the team owner");
  expect(await host.account.localProjectIds()).toEqual([id]);
  // Reading fails once a project is on its way to Cloud.
  await privateData.read("draft");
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
