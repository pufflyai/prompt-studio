import { afterAll, beforeAll, expect, test } from "bun:test";
import { Client } from "pg";
import {
  liveProtocolHeader,
  liveProtocolVersion,
  type ProjectMoveJob,
  projectMoveServicePath,
  type SyncRoute,
  syncPath,
  syncProtocolHeader,
  syncProtocolVersion,
} from "pst-sync-contracts";
import { createProjectDeletionWorker, createProjectMoveWorker } from "../project-deletion-worker";
import { startRelay } from "../service";
import { projectKey } from "../storage/accounts";
import { encode, randomId, sha256 } from "../storage/sync-fixture";
import { createTransportFixture } from "./integration-fixture";

const fixture = createTransportFixture();
const serviceToken = "owned-transport-fixture-move-secret";
const managerUrl = "https://manager.fixture.test";
const timeout = () => AbortSignal.timeout(5_000);
beforeAll(() => fixture.initialize());
afterAll(() => fixture.close());

const write = () => ({ updateId: randomId("update"), payload: encode(new Uint8Array([1, 2])), blobIds: [] });

const openProject = async () => {
  const context = await fixture.context({ projectDeletionRelayToken: serviceToken });
  // Another account has a project with the same ID, and its relay is a second replica on the same storage.
  const replica = await fixture.context({ workbenchId: context.scope.workbenchId });
  const server = startRelay({ hostname: "127.0.0.1", port: 0 }, context);
  const pg = new Client({ connectionString: fixture.relayDatabaseUrl });
  await pg.connect();
  const { accountId, workbenchId: projectId } = context.scope;
  const doc = { kind: "document", projectId, spaceOwner: null, documentId: randomId("doc") } as const;
  const headers = (token: string) => ({
    authorization: `Bearer ${token}`,
    [syncProtocolHeader]: String(syncProtocolVersion),
  });
  const relay = (token: string, route: SyncRoute, body?: object) =>
    fetch(new URL(syncPath(route), server.url), {
      method: "POST",
      headers: headers(token),
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  const manager = async (path: string, body?: object, token = context.device.token) => {
    const response = await context.managerHandler(
      new Request(managerUrl + path, {
        method: body ? "POST" : "GET",
        headers: { authorization: `Bearer ${token}` },
        ...(body ? { body: JSON.stringify(body) } : {}),
      }),
    );
    return { status: response.status, body: (await response.json()) as Record<string, string> };
  };
  const worker = { managerUrl, token: serviceToken, request: context.managerHandler };
  return {
    url: server.url,
    headers,
    context,
    replica,
    accountId,
    projectId,
    doc,
    relay,
    manager,
    pg,
    move: (team?: string) =>
      manager(`/v1/workbenches/${projectId}/move${team ? `?accountId=${team}` : ""}`, {}).then(
        ({ body }) => body.state,
      ),
    job: async () =>
      ((await manager(projectMoveServicePath, undefined, serviceToken)).body as unknown as ProjectMoveJob[])[0]!,
    runMoves: createProjectMoveWorker({ ...worker, moveProject: context.sync.moveProject }),
    runDeletions: createProjectDeletionWorker({ ...worker, deleteProject: context.sync.deleteProject }),
    async createTeam() {
      const team = (await manager("/v1/teams", { name: "Studio" })).body.accountId!;
      await context.manager.setFeature({ accountId: team, feature: "relay", enabled: true });
      return team;
    },
    async teamToken(team: string) {
      const [project] = (await manager(`/v1/workbenches?accountId=${team}`)).body as unknown as { grantId: string }[];
      const access = await manager("/v1/environment-access", {
        workbenchId: projectId,
        accountId: team,
        grantId: project!.grantId,
      });
      return access.body.token!;
    },
    async upload(token: string) {
      const bytes = new Uint8Array([7, 8, 9]);
      const blob = { projectId, spaceOwner: null, blobId: randomId("blob") };
      const digest = sha256(bytes);
      const begin = { byteLength: bytes.length, sha256: digest };
      expect((await relay(token, { kind: "blob", ...blob, operation: "begin" }, begin)).status).toBe(200);
      const part = await fetch(new URL(syncPath({ kind: "part", ...blob, number: 1 }), server.url), {
        method: "PUT",
        headers: { ...headers(token), "pstdio-sha256": digest, "content-length": String(bytes.length) },
        body: bytes,
      });
      expect(part.status).toBe(200);
      expect((await relay(token, { kind: "blob", ...blob, operation: "finish" })).status).toBe(200);
      return async (reader: string) => {
        const response = await relay(reader, { kind: "blob", ...blob, operation: "read" }, { offset: 0 });
        return response.ok ? [...new Uint8Array(await response.arrayBuffer())] : response.status;
      };
    },
    live(token: string) {
      const url = new URL(syncPath({ kind: "live", projectId }), server.url);
      url.protocol = "ws:";
      const socket = new WebSocket(url, {
        headers: { ...headers(token), [liveProtocolHeader]: String(liveProtocolVersion) },
      });
      const [opened, ready, closed] = Array.from({ length: 3 }, () => Promise.withResolvers<void>());
      socket.addEventListener("open", () => opened!.resolve(), { once: true });
      socket.addEventListener("message", () => ready!.resolve(), { once: true });
      socket.addEventListener("close", () => closed!.resolve(), { once: true });
      return { opened: opened!.promise, ready: ready!.promise, closed: closed!.promise };
    },
    async close() {
      await server.stop(true);
      await Promise.all([context.close(), replica.close(), pg.end()]);
    },
  };
};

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
    const started = performance.now();
    expect((await relay(context.token, { ...doc, operation: "read" }, { after: 0 })).status).toBe(200);
    expect(performance.now() - started).toBeLessThan(1_000);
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
    await Bun.sleep(100);
    await runMoves(timeout());
    expect(await move(team)).toBe("moved");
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
});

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
