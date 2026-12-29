import { expect } from "bun:test";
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
import { encode, randomId, sha256 } from "../storage/sync-fixture";
import type { createTransportFixture } from "./integration-fixture";

export const serviceToken = "owned-transport-fixture-move-secret";
export const managerUrl = "https://manager.fixture.test";
export const timeout = () => AbortSignal.timeout(5_000);

export const write = () => ({ updateId: randomId("update"), payload: encode(new Uint8Array([1, 2])), blobIds: [] });

export const openMovableProject = async (fixture: ReturnType<typeof createTransportFixture>) => {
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
