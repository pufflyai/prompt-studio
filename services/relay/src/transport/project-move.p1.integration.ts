import { afterAll, beforeAll, expect, test } from "bun:test";
import { Client } from "pg";
import {
  projectClearJobsSchema,
  projectClearServicePath,
  type SyncRoute,
  syncPath,
  syncProtocolHeader,
  syncProtocolVersion,
} from "pst-sync-contracts";
import { createProjectClearWorker } from "../project-deletion-worker";
import { startRelay } from "../service";
import { projectKey } from "../storage/accounts";
import { encode, randomId, sha256 } from "../storage/sync-fixture";
import { createTransportFixture } from "./integration-fixture";

const fixture = createTransportFixture();
const serviceToken = "owned-transport-fixture-clear-secret";
const managerUrl = "https://manager.fixture.test";
beforeAll(() => fixture.initialize());
afterAll(() => fixture.close());

test("a project that moves to a team can come back to an empty place", async () => {
  const context = await fixture.context({ projectDeletionRelayToken: serviceToken });
  const { accountId, workbenchId: projectId } = context.scope;
  const replica = await fixture.context({ workbenchId: projectId });
  const server = startRelay({ hostname: "127.0.0.1", port: 0 }, context);
  const pg = new Client({ connectionString: fixture.relayDatabaseUrl });
  const doc = { kind: "document", projectId, spaceOwner: null, documentId: randomId("doc") } as const;
  const blob = { kind: "blob", projectId, spaceOwner: null, blobId: randomId("blob") } as const;
  const write = () => ({ updateId: randomId("update"), payload: encode(new Uint8Array([1, 2])), blobIds: [] });
  const relay = (token: string, route: SyncRoute, body?: object) =>
    fetch(new URL(syncPath(route), server.url), {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, [syncProtocolHeader]: String(syncProtocolVersion) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  const manager = async (path: string, token = context.device.token, body?: object) => {
    const response = await context.managerHandler(
      new Request(managerUrl + path, {
        method: body ? "POST" : "GET",
        headers: { authorization: `Bearer ${token}` },
        ...(body ? { body: JSON.stringify(body) } : {}),
      }),
    );
    return { status: response.status, body: (await response.json()) as { accountId?: string; state?: string } };
  };
  const move = (team?: string) =>
    manager(`/v1/workbenches/${projectId}/move${team ? `?accountId=${team}` : ""}`, undefined, {});
  const worker = createProjectClearWorker({
    managerUrl,
    token: serviceToken,
    clearProject: context.sync.clearProject,
    request: context.managerHandler,
  });
  const stored = async (account: string) =>
    (
      await pg.query(`SELECT "documentId" FROM relay_sync_documents WHERE "projectKey" = $1`, [
        projectKey(account, projectId),
      ])
    ).rowCount;
  try {
    await pg.connect();
    // The same project in another account must survive.
    expect((await relay(replica.token, { ...doc, operation: "updates" }, write())).status).toBe(200);
    const outsideObjects = await fixture.objectKeys();
    expect((await relay(context.token, { ...doc, operation: "updates" }, write())).status).toBe(200);
    const empty = { byteLength: 0, sha256: sha256(new Uint8Array()) };
    expect((await relay(context.token, { ...blob, operation: "begin" }, empty)).status).toBe(200);
    expect((await relay(context.token, { ...blob, operation: "finish" })).status).toBe(200);

    const team = (await manager("/v1/teams", undefined, { name: "Studio" })).body.accountId!;
    await context.manager.setFeature({ accountId: team, feature: "relay", enabled: true });
    expect(await move(team)).toEqual({ status: 200, body: { state: "moved" } });
    await worker(AbortSignal.timeout(5_000));
    expect(await stored(accountId)).toBe(1);

    expect((await move()).status).toBe(202);
    const jobs = projectClearJobsSchema.parse((await manager(projectClearServicePath, serviceToken)).body);
    const job = jobs.find((entry) => entry.accountId === accountId)!;
    // A failed run keeps the place closed and its work queued.
    const remove = context.assets.remove;
    context.assets.remove = async () => {
      throw new Error("Injected object store failure");
    };
    await expect(worker(AbortSignal.timeout(5_000))).rejects.toThrow("not cleared yet");
    expect((await move()).status).toBe(202);
    expect((await relay(context.token, { ...doc, operation: "updates" }, write())).status).toBe(410);
    context.assets.remove = remove;
    await Promise.all([
      context.sync.clearProject(job, AbortSignal.timeout(5_000)),
      replica.sync.clearProject(job, AbortSignal.timeout(5_000)),
    ]);
    expect(await stored(accountId)).toBe(0);
    expect(await stored(replica.scope.accountId)).toBe(1);
    expect(await fixture.objectKeys()).toEqual(outsideObjects);
    await worker(AbortSignal.timeout(5_000));

    expect(await move()).toEqual({ status: 200, body: { state: "moved" } });
    const { token } = await context.renew();
    expect((await relay(token, { ...doc, operation: "updates" }, write())).status).toBe(200);
    // A slow replica that repeats the finished job must not touch the project that came back.
    await replica.sync.clearProject(job, AbortSignal.timeout(5_000));
    expect(await (await relay(token, { ...doc, operation: "read" }, { after: 0 })).json()).toMatchObject({
      lastSequence: 1,
    });
  } finally {
    await server.stop(true);
    await Promise.all([context.close(), replica.close(), pg.end()]);
  }
});
