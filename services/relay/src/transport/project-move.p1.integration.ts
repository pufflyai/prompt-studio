import { afterAll, beforeAll, expect, test } from "bun:test";
import { createProjectMoveWorker } from "../project-deletion-worker";
import { projectKey } from "../storage/accounts";
import { randomId } from "../storage/sync-fixture";
import { createTransportFixture } from "./integration-fixture";
import { managerUrl, openMovableProject, serviceToken, timeout, write } from "./project-move.fixture";

const fixture = createTransportFixture();
const openProject = () => openMovableProject(fixture);
beforeAll(() => fixture.initialize());
afterAll(() => fixture.close());

test("a project moves to a team and back with its history, files and positions", async () => {
  const project = await openProject();
  const { context, replica, doc, relay, move, runMoves } = project;
  try {
    const updates = { ...doc, operation: "updates" } as const;
    const read = async (token: string) => {
      const response = await relay(token, { ...doc, operation: "read" }, { after: 0 });
      return response.ok ? ((await response.json()) as { lastSequence: number }).lastSequence : response.status;
    };
    expect((await relay(replica.token, updates, write())).status).toBe(200);
    for (let index = 0; index < 2; index++) expect((await relay(context.token, updates, write())).status).toBe(200);
    const file = await project.upload(context.token);
    const objects = await fixture.objectKeys();
    const live = project.live(context.token);
    await live.ready;

    const team = await project.createTeam();
    expect(await move(team)).toBe("moving");
    const job = await project.job();
    // The project keeps working until the relay starts, also when no relay ever does.
    expect((await relay(context.token, updates, write())).status).toBe(200);
    await runMoves(timeout());
    await live.closed;
    expect(await move(team)).toBe("moved");

    const member = await project.teamToken(team);
    expect(await read(context.token)).toBe(410);
    expect(await file(context.token)).toBe(410);
    expect(await read(member)).toBe(3);
    expect(await file(member)).toEqual([7, 8, 9]);
    expect((await relay(member, updates, write())).status).toBe(200);
    // The team's quota pays for the project now.
    const owned = await project.pg.query('SELECT "projectKey" FROM relay_sync_projects WHERE "accountId" = $1', [team]);
    expect(owned.rowCount).toBe(1);

    expect(await move()).toBe("moving");
    await runMoves(timeout());
    expect(await move()).toBe("moved");
    const { token } = await context.renew();
    expect(await read(member)).toBe(410);
    // A slow replica can repeat a finished move after the project came back.
    await replica.sync.moveProject(job, timeout());
    expect(await read(token)).toBe(4);
    expect(await file(token)).toEqual([7, 8, 9]);
    expect(await read(replica.token)).toBe(1);
    for (const key of objects) expect(await fixture.objectKeys()).toContain(key);
  } finally {
    await project.close();
  }
});

test("two relays share an interrupted move, and an unrelated copy in the new place is removed first", async () => {
  const project = await openProject();
  const { context, replica, doc, relay, move, runMoves } = project;
  try {
    const updates = { ...doc, operation: "updates" } as const;
    expect((await relay(context.token, updates, write())).status).toBe(200);
    const team = await project.createTeam();
    // An older copy with the same project ID was left in the team's storage.
    const address = {
      projectKey: projectKey(team, project.projectId),
      spaceOwner: null,
      documentId: randomId("stale"),
    };
    await replica.sync.documents.appendUpdate(address, { accountId: team, deviceId: "old-device" }, write());

    expect(await move(team)).toBe("moving");
    const job = await project.job();
    const lost = createProjectMoveWorker({
      managerUrl,
      token: serviceToken,
      moveProject: context.sync.moveProject,
      async request(request) {
        const finish = request.method === "POST" && (await request.clone().text()).includes("finish");
        if (finish) throw new Error("Injected loss of the report");
        return context.managerHandler(request);
      },
    });
    await expect(lost(timeout())).rejects.toThrow("not moved yet");
    expect(await move(team)).toBe("moving");
    await Promise.all([replica.sync.moveProject(job, timeout()), context.sync.moveProject(job, timeout())]);
    await runMoves(timeout());
    expect(await move(team)).toBe("moved");

    const member = await project.teamToken(team);
    const old = await relay(member, { ...doc, documentId: address.documentId, operation: "read" }, { after: 0 });
    expect(await old.json()).toMatchObject({ lastSequence: 0 });
    expect(await (await relay(member, { ...doc, operation: "read" }, { after: 0 })).json()).toMatchObject({
      lastSequence: 1,
    });
  } finally {
    await project.close();
  }
});

test("permanent deletion removes a moved project's data", async () => {
  const project = await openProject();
  const { context, doc, relay, move, runMoves } = project;
  try {
    const before = await fixture.objectKeys();
    expect((await relay(context.token, { ...doc, operation: "updates" }, write())).status).toBe(200);
    await project.upload(context.token);
    const team = await project.createTeam();
    await move(team);
    await runMoves(timeout());
    const member = await project.teamToken(team);
    const path = `/v1/workbenches/${project.projectId}/deletion?accountId=${team}`;
    expect((await project.manager(path, { confirm: true })).status).toBe(202);
    await project.runDeletions(timeout());
    expect((await project.manager(path)).body).toMatchObject({ state: "completed" });
    expect(await fixture.objectKeys()).toEqual(before);
    for (const token of [member, context.token])
      expect((await relay(token, { ...doc, operation: "read" }, { after: 0 })).status).toBe(410);
  } finally {
    await project.close();
  }
});
