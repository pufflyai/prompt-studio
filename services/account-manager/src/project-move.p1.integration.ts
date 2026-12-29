import { afterAll, beforeAll, expect, test } from "bun:test";
import { connectDevice, createAuthorityFixture, deviceProfile, provisionAccount } from "./authority.fixture";
import * as implementation from "./index";
import { authenticationConfig } from "./manager-authentication.fixture";

const fixture = createAuthorityFixture(implementation);
const relayToken = "disposable-relay-deletion-credential-fixture";
const config = () => ({ ...authenticationConfig(fixture.databaseUrl), projectDeletionRelayToken: relayToken });
const clears = "/internal/v1/project-clears";

beforeAll(() => fixture.initialize());
afterAll(() => fixture.close());

const open = () => {
  const owner = fixture.owner();
  const manager = implementation.createManagerAuthentication(config());
  const handle = implementation.createManagerHandler(manager, config().origin);
  const send = async (path: string, token: string, body?: unknown) => {
    const response = await handle(
      new Request(config().origin + path, {
        method: body === undefined ? "GET" : "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );
    return { status: response.status, body: await response.json() };
  };
  const move = (token: string, project: string, place?: string) =>
    send(`/v1/workbenches/${project}/move${place ? `?accountId=${place}` : ""}`, token, {});
  const createTeam = async (token: string, membersOpenAllProjects = true) => {
    const { accountId } = (await send("/v1/teams", token, { name: "Studio", membersOpenAllProjects })).body;
    await owner.setFeature({ accountId, feature: "relay", enabled: true });
    return accountId as string;
  };
  const join = async (ownerToken: string, team: string) => {
    const personal = await provisionAccount(owner);
    const device = await owner.registerDevice({ accountId: personal, ...deviceProfile() });
    const { code } = (await send(`/v1/teams/${team}/invite-codes`, ownerToken, {})).body;
    await manager.devices.acceptInvitation(device.token, code);
    return { ...device, accountId: personal };
  };
  return { owner, manager, send, move, createTeam, join, close: () => Promise.all([owner.close(), manager.close()]) };
};

test("a personal project moves to a team with its history, and every member can open it", async () => {
  const { owner, manager, move, createTeam, join, close } = open();
  try {
    const accountId = await provisionAccount(owner);
    const device = await connectDevice(owner, accountId, "notes");
    const before = (await manager.devices.keys(device.token, "notes"))!;
    const team = await createTeam(device.token);
    const early = await join(device.token, team);

    expect(await move(device.token, "notes", team)).toEqual({ status: 200, body: { state: "moved" } });
    expect(await manager.devices.workbenches(device.token)).toEqual([]);
    const [project] = await manager.devices.workbenches(device.token, team);
    expect(project).toMatchObject({ workbenchId: "notes", movedFrom: [accountId] });
    await expect(manager.renew(device.token, "notes")).rejects.toThrow();

    // The old key opens the history, and a new one seals what comes next.
    const after = (await manager.devices.keys(device.token, "notes", team, project.grantId))!;
    expect(after.project).toHaveLength(2);
    expect(after.project[0]).toEqual(before.project[0]);
    expect(after.personal).toEqual(before.personal);

    const late = await join(device.token, team);
    for (const member of [early, late]) {
      const [shared] = await manager.devices.workbenches(member.token, team);
      const keys = (await manager.devices.keys(member.token, "notes", team, shared.grantId))!;
      expect(keys.project).toEqual(after.project);
      // Private history of another person never travels to a member.
      expect(keys.personal).not.toEqual(after.personal);
    }
    expect(await move(device.token, "notes", team)).toEqual({ status: 200, body: { state: "moved" } });
  } finally {
    await close();
  }
});

test("a project comes back only after its old copy is cleared, and members lose the new key", async () => {
  const { owner, manager, send, move, createTeam, join, close } = open();
  try {
    const accountId = await provisionAccount(owner);
    const device = await connectDevice(owner, accountId, "plans");
    const before = (await manager.devices.keys(device.token, "plans"))!;
    const team = await createTeam(device.token);
    const member = await join(device.token, team);
    await move(device.token, "plans", team);
    expect((await send(clears, relayToken)).body).toEqual([]);
    // Sync cannot start again beside the old copy.
    expect((await send("/v1/workbenches/plans", device.token, {})).status).toBe(409);

    expect(await move(device.token, "plans")).toEqual({ status: 202, body: { state: "preparing" } });
    expect(await manager.devices.workbenches(device.token, team)).toHaveLength(1);
    const { body: jobs } = await send(clears, relayToken);
    expect(jobs).toEqual([{ accountId, workbenchId: "plans", operationId: expect.any(String) }]);
    expect((await send(clears, device.token)).status).toBe(401);
    expect((await send(clears, relayToken, { ...jobs[0], operationId: "another" })).status).toBe(200);
    expect((await move(device.token, "plans")).status).toBe(202);

    expect((await send(clears, relayToken, jobs[0])).status).toBe(200);
    expect(await move(device.token, "plans")).toEqual({ status: 200, body: { state: "moved" } });
    expect(await manager.devices.workbenches(device.token)).toEqual([{ workbenchId: "plans", movedFrom: [team] }]);
    const after = (await manager.devices.keys(device.token, "plans"))!;
    expect(after.project.map(({ generation }) => generation)).toEqual([1, 2, 3]);
    expect(after.personal).toEqual(before.personal);
    expect(await manager.devices.workbenches(member.token, team)).toEqual([]);
    await expect(manager.renew(member.token, "plans", team)).rejects.toThrow();
  } finally {
    await close();
  }
});

test("deleting a moved project permanently also removes its old copy now", async () => {
  const { owner, send, move, createTeam, close } = open();
  try {
    const accountId = await provisionAccount(owner);
    const device = await connectDevice(owner, accountId, "drafts");
    const team = await createTeam(device.token);
    await move(device.token, "drafts", team);
    expect((await send(clears, relayToken)).body).not.toContainEqual(expect.objectContaining({ accountId }));
    const deleted = await send(`/v1/workbenches/drafts/deletion?accountId=${team}`, device.token, { confirm: true });
    expect(deleted.status).toBe(202);
    expect((await send(clears, relayToken)).body).toContainEqual(
      expect.objectContaining({ accountId, workbenchId: "drafts" }),
    );
  } finally {
    await close();
  }
});

test("only the owner can move a project, and only to a place with Cloud", async () => {
  const { owner, manager, send, move, createTeam, join, close } = open();
  try {
    const device = await connectDevice(owner, await provisionAccount(owner), "budget");
    const team = await createTeam(device.token);
    const member = await join(device.token, team);
    await move(device.token, "budget", team);
    // A member who asks for it gets an empty project of their own at most, never the team's keys.
    expect((await move(member.token, "budget", team)).status).toBe(403);
    await move(member.token, "budget");
    const own = (await manager.devices.keys(member.token, "budget"))!;
    const [shared] = await manager.devices.workbenches(device.token, team);
    const teamKeys = (await manager.devices.keys(device.token, "budget", team, shared.grantId))!;
    expect(teamKeys.project.map(({ secret }) => secret)).not.toContain(own.project[0].secret);

    const { accountId: closed } = (await send("/v1/teams", device.token, { name: "No Cloud" })).body;
    expect((await move(device.token, "budget", closed)).status).toBe(403);
    expect(await manager.devices.workbenches(device.token, team)).toHaveLength(1);
  } finally {
    await close();
  }
});

test("a paused project returns to the same team, and older teams keep their access lists", async () => {
  const { owner, manager, send, move, createTeam, join, close } = open();
  try {
    const device = await connectDevice(owner, await provisionAccount(owner), "archive");
    const team = await createTeam(device.token, false);
    const member = await join(device.token, team);
    await move(device.token, "archive", team);
    expect(await manager.devices.workbenches(member.token, team)).toEqual([]);
    const [project] = await manager.devices.workbenches(device.token, team);
    const before = (await manager.devices.keys(device.token, "archive", team, project.grantId))!;

    expect((await send(`/v1/workbenches/archive/remove?accountId=${team}`, device.token, {})).status).toBe(200);
    expect((await move(device.token, "archive", team)).body).toEqual({ state: "moved" });
    const [returned] = await manager.devices.workbenches(device.token, team);
    const after = (await manager.devices.keys(device.token, "archive", team, returned.grantId))!;
    expect(after.project.slice(0, before.project.length)).toEqual(before.project);

    const everyone = await createTeam(device.token);
    await manager.devices.addWorkbench(device.token, "fresh", everyone);
    await expect(
      manager.devices.updateProjectAccess(device.token, everyone, "fresh", member.accountId, true),
    ).rejects.toThrow("Everyone in this team");
  } finally {
    await close();
  }
});

test("a restored snapshot keeps where a project moved, and an older one cannot move it back", async () => {
  const { owner, manager, move, createTeam, close } = open();
  try {
    const accountId = await provisionAccount(owner);
    const device = await connectDevice(owner, accountId, "restored");
    await manager.devices.keys(device.token, "restored");
    const team = await createTeam(device.token);
    const older = await owner.snapshot();
    await move(device.token, "restored", team);
    const snapshot = await owner.snapshot();
    expect(snapshot.workbenches).toContainEqual({ accountId: team, id: "restored", movedFrom: [accountId] });
    expect(snapshot.projectClears).toContainEqual(expect.objectContaining({ accountId, workbenchId: "restored" }));
    expect(snapshot.teams).toContainEqual({ accountId: team, name: "Studio", membersOpenAllProjects: true });

    await owner.restore("older-snapshot", older);
    const restored = await owner.snapshot();
    expect(restored.workbenches.filter(({ id }) => id === "restored")).toHaveLength(1);
    expect(new Set(restored.keys.filter((key) => key.workbenchId === "restored").map((key) => key.accountId))).toEqual(
      new Set([team]),
    );
  } finally {
    await close();
  }
});
