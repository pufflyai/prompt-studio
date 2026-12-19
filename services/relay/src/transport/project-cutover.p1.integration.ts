import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { createDocumentRelay, cutoverProject, ProjectUpgradedError } from "pstdio-sync/relay";
import { syncPath, syncProtocolHeader } from "pstdio-sync-contracts";
import { createRelayAssets } from "../assets/assets";
import { defaultRelayLimits } from "../limits";
import { migrateRelayStorage } from "../storage/database";
import { createSyncOwners } from "./owners";
import { handleSyncRequest } from "./sync-http";

test("only v2 members can freeze a project and legacy readers keep access after uploads stop", async () => {
  const databaseUrl = process.env.SYNC_TEST_DATABASE_URL!;
  await migrateRelayStorage(databaseUrl, resolve(import.meta.dir, "../../drizzle"));
  // These requests must complete before reaching object storage.
  const config = {
    databaseUrl,
    bucket: "unused",
    s3: {
      region: "us-east-1",
      endpoint: "http://127.0.0.1:1",
      credentials: { accessKeyId: "fixture", secretAccessKey: "fixture" },
    },
  };
  const assets = createRelayAssets(config);
  const projectId = crypto.randomUUID();
  const owners = {
    ...createSyncOwners({ ...config, assets, limits: defaultRelayLimits }),
    assets,
    verifyAccess: async (token: string) => ({
      accountId: "test",
      workbenchId: token === "unrelated" ? "unrelated" : projectId,
      ...(token === "restricted" && { userId: "restricted" }),
      environmentId: "device",
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    }),
  };
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      return (
        (await handleSyncRequest(
          owners,
          () => false,
          request,
          () => {},
        )) ?? new Response(null, { status: 500 })
      );
    },
  });
  const input = {
    origin: server.url.origin,
    projectId,
    token: async () => "member",
    signal: new AbortController().signal,
  };
  try {
    const url = new URL(syncPath({ kind: "cutover", projectId }), input.origin);
    const request = (version: number, token: string) =>
      fetch(url, {
        method: "POST",
        headers: { [syncProtocolHeader]: String(version), authorization: `Bearer ${token}` },
      });
    expect((await request(1, "member")).status).toBe(400);
    expect((await request(2, "unrelated")).status).toBe(401);
    expect((await request(2, "restricted")).status).toBe(403);
    expect(await cutoverProject(input)).toEqual({ documents: [] });
    const relay = createDocumentRelay({
      ...input,
      space: { projectId, spaceOwner: null },
      documentId: crypto.randomUUID(),
    });
    const update = { updateId: crypto.randomUUID(), blobIds: [], payload: "AA==" };
    await expect(relay.update(update)).rejects.toBeInstanceOf(ProjectUpgradedError);
    await expect(
      relay.replace({
        stateId: crypto.randomUUID(),
        baseStateId: null,
        through: 0,
        summary: "AA==",
        blobIds: [],
        payload: "AA==",
      }),
    ).rejects.toBeInstanceOf(ProjectUpgradedError);
    await expect(relay.blobs.put(crypto.randomUUID(), new Uint8Array([0]))).rejects.toBeInstanceOf(
      ProjectUpgradedError,
    );
    expect(await relay.read(0)).toMatchObject({ status: "updates", lastSequence: 0 });
  } finally {
    await server.stop(true);
    owners.live.closeAll();
    await owners.sync.close();
    await assets.close();
  }
});
