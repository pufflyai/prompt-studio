import { afterAll, beforeAll, expect, test } from "bun:test";
import { connectDevice, createAuthorityFixture, provisionAccount } from "./authority.fixture";
import * as implementation from "./index";
import { openProjectMoves } from "./project-move.fixture";

const fixture = createAuthorityFixture(implementation);
const replacementFixture = createAuthorityFixture(implementation);
const open = () => openProjectMoves(fixture);

beforeAll(() => Promise.all([fixture.initialize(), replacementFixture.initialize()]));
afterAll(() => Promise.all([fixture.close(), replacementFixture.close()]));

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
    expect(snapshot.workbenches).toContainEqual({ accountId: team, id: "restored" });
    expect(snapshot.projectMoves).toContainEqual(
      expect.objectContaining({ fromAccountId: accountId, toAccountId: team, workbenchId: "restored" }),
    );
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

test("a snapshot from before a move replaced an unused copy can still be restored", async () => {
  const { owner, manager, send, move, createTeam, close } = open();
  try {
    const accountId = await provisionAccount(owner);
    const device = await connectDevice(owner, accountId, "replaced");
    const team = await createTeam(device.token);
    await manager.devices.addWorkbench(device.token, "replaced", team);
    const [unused] = await manager.devices.workbenches(device.token, team);
    await manager.devices.keys(device.token, "replaced", team, unused.grantId);
    expect((await send(`/v1/workbenches/replaced/remove?accountId=${team}`, device.token, {})).status).toBe(200);
    await manager.devices.keys(device.token, "replaced");
    const older = await owner.snapshot();

    expect((await move(device.token, "replaced", team)).body).toEqual({ state: "moved" });
    const keysOf = (snapshot: typeof older) => snapshot.keys.filter((key) => key.workbenchId === "replaced");
    const current = keysOf(await owner.snapshot());
    await owner.restore("replaced-snapshot", older);
    expect(keysOf(await owner.snapshot())).toEqual(current);
  } finally {
    await close();
  }
});

test("a snapshot from after another move restores every key over an older state", async () => {
  const { owner, manager, move, createTeam, close } = openProjectMoves(fixture);
  const replacement = openProjectMoves(replacementFixture);
  try {
    const accountId = await provisionAccount(owner);
    const device = await connectDevice(owner, accountId, "returning");
    await manager.devices.keys(device.token, "returning");
    const team = await createTeam(device.token);
    const older = await owner.snapshot();
    const moveTo = async (place?: string) => {
      expect((await move(device.token, "returning", place)).body).toEqual({ state: "moved" });
      const [{ grantId }] = await manager.devices.workbenches(device.token, place);
      await manager.devices.keys(device.token, "returning", place, grantId);
      return owner.snapshot();
    };
    const first = await moveTo(team);
    await moveTo();
    const newer = await moveTo(team);
    const keysOf = (snapshot: typeof older) => snapshot.keys.filter((key) => key.workbenchId === "returning");
    expect(keysOf(newer).length).toBeGreaterThan(keysOf(first).length);

    await replacement.owner.restore("first", first);
    await replacement.owner.restore("newer", newer);
    expect(keysOf(await replacement.owner.snapshot())).toEqual(keysOf(newer));
  } finally {
    await Promise.all([close(), replacement.close()]);
  }
});
