import { afterAll, beforeAll, expect, test } from "bun:test";
import { connectDevice, createAuthorityFixture, deviceProfile, provisionAccount } from "./authority.fixture";
import * as implementation from "./index";
import { moves, openProjectMoves, relayToken } from "./project-move.fixture";

const fixture = createAuthorityFixture(implementation);

beforeAll(() => fixture.initialize());
afterAll(() => fixture.close());

const open = () => openProjectMoves(fixture);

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

test("a project keeps syncing in its old place until the relay has moved it, and can come back", async () => {
  const { owner, manager, send, ask, job, step, move, createTeam, join, close } = open();
  try {
    const accountId = await provisionAccount(owner);
    const device = await connectDevice(owner, accountId, "plans");
    const before = (await manager.devices.keys(device.token, "plans"))!;
    const team = await createTeam(device.token);
    const otherTeam = await createTeam(device.token);
    const member = await join(device.token, team);

    expect(await ask(device.token, "plans", team)).toEqual({ status: 202, body: { state: "moving" } });
    expect((await ask(device.token, "plans", team)).status).toBe(202);
    const requested = (await job("plans"))!;
    expect(requested).toEqual({
      operationId: expect.any(String),
      workbenchId: "plans",
      fromAccountId: accountId,
      toAccountId: team,
    });
    expect((await send(moves, device.token)).status).toBe(401);
    // Each device of the person can show the move. Members of the team do not learn about it.
    const moving = async (token: string) => (await send("/v1/account", token)).body.projectMoves;
    const unfinished = [{ workbenchId: "plans", toAccountId: team }];
    expect(await moving(device.token)).toEqual(unfinished);
    expect(await moving(member.token)).toBeUndefined();
    expect(await step(requested.operationId, "finish")).toBe(false);
    expect(await step(requested.operationId, "start")).toBe(true);
    expect(await moving(device.token)).toEqual(unfinished);
    // Another choice must wait for this move. An answer that it moves there would not be true.
    for (const place of [undefined, otherTeam]) expect((await ask(device.token, "plans", place)).status).toBe(409);
    expect((await ask(device.token, "plans", team)).status).toBe(202);
    await manager.renew(device.token, "plans");
    expect(await manager.devices.workbenches(device.token, team)).toEqual([]);
    // The relay can have moved the data by now, so nothing may remove the project here.
    expect((await send("/v1/workbenches/plans/deletion", device.token, { confirm: true })).status).toBe(409);

    // A lost answer makes the relay report the same steps again.
    for (const name of ["start", "finish", "finish"] as const)
      expect(await step(requested.operationId, name)).toBe(true);
    expect(await job("plans")).toBeUndefined();
    expect(await moving(device.token)).toBeUndefined();
    expect((await ask(device.token, "plans", team)).body).toEqual({ state: "moved" });
    expect((await send("/v1/workbenches/plans", device.token, {})).status).toBe(409);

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

test("a move that did not start can be changed or cancelled", async () => {
  const { owner, manager, send, ask, job, step, move, createTeam, close } = open();
  try {
    const accountId = await provisionAccount(owner);
    const device = await connectDevice(owner, accountId, "choice");
    await manager.devices.keys(device.token, "choice");
    const [first, second] = [await createTeam(device.token), await createTeam(device.token)];
    await ask(device.token, "choice", first);
    const dropped = (await job("choice"))!;
    await ask(device.token, "choice", second);
    expect(await step(dropped.operationId, "start")).toBe(false);
    expect(await job("choice")).toMatchObject({ toAccountId: second });
    expect(await ask(device.token, "choice")).toEqual({ status: 200, body: { state: "moved" } });
    expect(await job("choice")).toBeUndefined();

    await ask(device.token, "choice", first);
    await owner.setFeature({ accountId: first, feature: "relay", enabled: false });
    expect(await step((await job("choice"))!.operationId, "start")).toBe(false);
    expect((await ask(device.token, "choice", first)).status).toBe(403);

    await ask(device.token, "choice", second);
    expect((await send("/v1/workbenches/choice/remove", device.token, {})).status).toBe(200);
    expect(await job("choice")).toBeUndefined();
    // A paused project moves too, and every earlier place leads to the current one.
    await move(device.token, "choice", second);
    await owner.setFeature({ accountId: first, feature: "relay", enabled: true });
    await move(device.token, "choice", first);
    const [project] = await manager.devices.workbenches(device.token, first);
    expect(project!.movedFrom!.sort()).toEqual([accountId, second].sort());
  } finally {
    await close();
  }
});

test("a project cannot stop syncing while the relay moves it", async () => {
  const { owner, manager, send, ask, job, step, createTeam, close } = open();
  try {
    const device = await connectDevice(owner, await provisionAccount(owner), "leaving");
    await manager.devices.keys(device.token, "leaving");
    const team = await createTeam(device.token);
    await ask(device.token, "leaving", team);
    const { operationId } = (await job("leaving"))!;
    expect(await step(operationId, "start")).toBe(true);
    const refused = await send("/v1/workbenches/leaving/remove", device.token, {});
    expect(refused).toMatchObject({ status: 409 });
    expect(await manager.devices.workbenches(device.token)).toEqual([{ workbenchId: "leaving" }]);

    expect(await step(operationId, "finish")).toBe(true);
    const remove = `/v1/workbenches/leaving/remove?accountId=${team}`;
    expect((await send(remove, device.token, {})).status).toBe(200);
    expect(await manager.devices.workbenches(device.token, team)).toEqual([]);
  } finally {
    await close();
  }
});

test("deleting a moved project permanently ends its identity in every place", async () => {
  const { owner, send, move, createTeam, close } = open();
  try {
    const accountId = await provisionAccount(owner);
    const device = await connectDevice(owner, accountId, "drafts");
    await owner.setFeature({ accountId, feature: "relay", enabled: true });
    const team = await createTeam(device.token);
    await move(device.token, "drafts", team);
    const deleted = await send(`/v1/workbenches/drafts/deletion?accountId=${team}`, device.token, { confirm: true });
    expect(deleted.status).toBe(202);
    const jobs = (await send("/internal/v1/project-deletions", relayToken)).body;
    for (const place of [accountId, team])
      expect(jobs).toContainEqual(expect.objectContaining({ accountId: place, workbenchId: "drafts" }));
    expect((await send("/v1/workbenches/drafts", device.token, {})).status).toBe(410);
  } finally {
    await close();
  }
});

test("a project that comes back brings its members' private history, also through a backup", async () => {
  const { owner, manager, move, createTeam, join, close } = open();
  try {
    const accountId = await provisionAccount(owner);
    const device = await connectDevice(owner, accountId, "journal");
    const team = await createTeam(device.token);
    const member = await join(device.token, team);
    await move(device.token, "journal", team);
    const read = async (token: string) => {
      const [project] = await manager.devices.workbenches(token, team);
      return (await manager.devices.keys(token, "journal", team, project!.grantId))!.personal;
    };
    const before = await read(member.token);
    await move(device.token, "journal");

    const snapshot = await owner.snapshot();
    expect(snapshot.keys).toContainEqual(expect.objectContaining({ accountId, ownerId: member.accountId }));

    // A lost device must not hold the current key once the project is shared again.
    const other = { accountId: member.accountId, ...deviceProfile() };
    const next = await owner.registerDevice(other);
    await manager.devices.remove(next.token, member.deviceId);
    await move(device.token, "journal", team);
    const after = await read(next.token);
    expect(after).toHaveLength(before.length + 1);
    expect(after[0]).toEqual(before[0]);

    await owner.restore(crypto.randomUUID(), await owner.snapshot());
    expect((await owner.snapshot()).keys).toContainEqual(expect.objectContaining({ ownerId: member.accountId }));
  } finally {
    await close();
  }
});

test("nothing can start syncing where a project is about to arrive", async () => {
  const { owner, manager, send, ask, job, step, move, createTeam, close } = open();
  try {
    const accountId = await provisionAccount(owner);
    const device = await connectDevice(owner, accountId, "sketch");
    await manager.devices.keys(device.token, "sketch");
    const team = await createTeam(device.token);
    await ask(device.token, "sketch", team);
    const early = await send(`/v1/workbenches/sketch?accountId=${team}`, device.token, {});
    expect(early.status).toBe(409);
    const { operationId } = (await job("sketch"))!;
    await step(operationId, "start");
    await step(operationId, "finish");
    expect((await ask(device.token, "sketch", team)).body).toEqual({ state: "moved" });

    // A project without any keys yet can be paused in its new place and still come back.
    const empty = await connectDevice(owner, accountId, "empty");
    await owner.setFeature({ accountId, feature: "relay", enabled: true });
    await ask(empty.token, "empty", team);
    await move(empty.token, "empty", team);
    expect((await send(`/v1/workbenches/empty/remove?accountId=${team}`, empty.token, {})).status).toBe(200);
    expect(await move(empty.token, "empty")).toEqual({ status: 200, body: { state: "moved" } });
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
