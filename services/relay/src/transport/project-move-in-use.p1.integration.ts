import { afterAll, beforeAll, expect, test } from "bun:test";
import { syncPath } from "pst-sync-contracts";
import { projectKey } from "../storage/accounts";
import { randomId } from "../storage/sync-fixture";
import { createTransportFixture } from "./integration-fixture";
import { openMovableProject, timeout, write } from "./project-move.fixture";

const fixture = createTransportFixture();
const openProject = () => openMovableProject(fixture);
beforeAll(() => fixture.initialize());
afterAll(() => fixture.close());

// A busy move waits 1 s for the reader, then leaves the project open for 3 s before the next attempt.
test("a project in use moves later, and a write that began before the move is refused after it", async () => {
  const project = await openProject();
  const { context, replica, accountId, projectId, doc, relay, move, runMoves } = project;
  try {
    expect((await relay(context.token, { ...doc, operation: "updates" }, write())).status).toBe(200);
    const team = await project.createTeam();
    expect(await move(team)).toBe("moving");
    const job = await project.job();

    // Someone downloads a large file from the project.
    const { projectAccess } = context.sync;
    const download = await projectAccess.response(projectKey(accountId, projectId), timeout(), async () => {
      const body = new ReadableStream({ start: (controller) => controller.enqueue(new Uint8Array([1])) });
      return new Response(body, { headers: { "content-type": "application/octet-stream" } });
    });
    const waiting = context.sync.moveProject(job, timeout());
    // Other projects do not notice, and requests of this one succeed after a short wait.
    const other = projectAccess.locate(projectKey(accountId, randomId("other")));
    const slowest = Bun.sleep(500).then(() => "late");
    expect(await Promise.race([other.then(() => "answered"), slowest])).toBe("answered");
    expect((await relay(context.token, { ...doc, operation: "read" }, { after: 0 })).status).toBe(200);
    expect(await waiting).toBe(false);
    await runMoves(timeout());
    expect(await move(team)).toBe("moving");
    await download!.body!.cancel();

    // The body of a write arrives slowly.
    const body = JSON.stringify(write());
    const rest = Promise.withResolvers<void>();
    const slow = fetch(new URL(syncPath({ ...doc, operation: "updates" }), project.url), {
      method: "POST",
      headers: project.headers(context.token),
      body: new ReadableStream({
        async start(controller) {
          controller.enqueue(new TextEncoder().encode(body.slice(0, 10)));
          await rest.promise;
          controller.enqueue(new TextEncoder().encode(body.slice(10)));
          controller.close();
        },
      }),
    });
    // Between two attempts the project stays open for longer than it was closed.
    while ((await move(team)) === "moving") {
      await runMoves(timeout());
      expect((await relay(context.token, { ...doc, operation: "read" }, { after: 0 })).status).toBeOneOf([200, 410]);
      await Bun.sleep(200);
    }
    rest.resolve();
    expect((await slow).status).toBe(410);
    const member = await project.teamToken(team);
    expect(await (await relay(member, { ...doc, operation: "read" }, { after: 0 })).json()).toMatchObject({
      lastSequence: 1,
    });
    expect((await relay(replica.token, { ...doc, operation: "updates" }, write())).status).toBe(200);
  } finally {
    await project.close();
  }
}, 10_000);

test("a project moves although its devices keep downloading", async () => {
  const project = await openProject();
  const { context, accountId, projectId, doc, relay, move, runMoves } = project;
  const stopped = new AbortController();
  try {
    expect((await relay(context.token, { ...doc, operation: "updates" }, write())).status).toBe(200);
    const team = await project.createTeam();
    expect(await move(team)).toBe("moving");
    // Each device starts its next download as soon as one ends, and the downloads overlap.
    const downloads = [0, 300].map(async (offset) => {
      await Bun.sleep(offset);
      while (!stopped.signal.aborted) {
        const response = await context.sync.projectAccess
          .response(projectKey(accountId, projectId), timeout(), async () => {
            const body = new ReadableStream({
              async start(controller) {
                await Bun.sleep(600);
                controller.close();
              },
            });
            return new Response(body, { headers: { "content-type": "application/octet-stream" } });
          })
          .catch((error) => error as { status: number });
        if (!(response instanceof Response)) return expect(response!.status).toBe(410);
        await response.arrayBuffer();
      }
    });
    await Bun.sleep(400);
    await runMoves(timeout());
    expect(await move(team)).toBe("moved");
    await Promise.all(downloads);
  } finally {
    stopped.abort();
    await project.close();
  }
});

test("removing an old copy that is still being read does not hold up other projects", async () => {
  const project = await openProject();
  const { context, replica, doc, relay, move } = project;
  try {
    expect((await relay(context.token, { ...doc, operation: "updates" }, write())).status).toBe(200);
    const team = await project.createTeam();
    const stale = projectKey(team, project.projectId);
    const address = { projectKey: stale, spaceOwner: null, documentId: randomId("stale") };
    await replica.sync.documents.appendUpdate(address, { accountId: team, deviceId: "old-device" }, write());
    await move(team);
    const job = await project.job();
    const reading = await context.sync.projectAccess.response(stale, timeout(), async () => {
      const body = new ReadableStream({ start: (controller) => controller.enqueue(new Uint8Array([1])) });
      return new Response(body, { headers: { "content-type": "application/octet-stream" } });
    });
    const deletion = context.sync.deleteProject(
      { ...job, accountId: replica.scope.accountId, operationId: randomId("deletion") } as never,
      timeout(),
    );
    const waiting = context.sync.moveProject(job, timeout());
    await Bun.sleep(100);
    const answered = relay(context.token, { ...doc, operation: "read" }, { after: 0 }).then(({ status }) => status);
    expect(await Promise.race([answered, Bun.sleep(500).then(() => "late")])).toBe(200);
    expect(await waiting).toBe(false);
    await deletion;
    await reading!.body!.cancel();
    while (!(await context.sync.moveProject(job, timeout()))) await Bun.sleep(200);
  } finally {
    await project.close();
  }
}, 10_000);

// Every request shares a pool of two connections, so one request may never need two of them.
test("many devices can connect at the same moment", async () => {
  const project = await openProject();
  try {
    const { token } = project.context;
    const answered = Array.from({ length: 8 }, () => project.live(token).opened);
    const blocked = Bun.sleep(3_000).then(() => {
      throw new Error("The live connections block each other");
    });
    await Promise.race([Promise.all(answered), blocked]);
  } finally {
    await project.close();
  }
});
