import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { extensionTransportName } from "pstdio-api-contracts/extension-host";
import { createDb, createExtensionStorageDBService, createResourceLinksDBService } from "pstdio-db";
import { createSqliteCoreServices, openSqliteDatabase } from "pstdio-db/sqlite";
import { createTransportFixture, startRelay } from "pstdio-relay/testing";
import { createSyncSpace } from "pstdio-sync/encryption";
import { createDocumentRelay } from "pstdio-sync/relay";
import { createAppRecordsServices } from "../records/service";
import { createLegacyBridge } from "../relay/legacy-bridge";
import { prepareSqliteRelayCutover } from "./preferences";

const fixture = createTransportFixture();
beforeAll(() => fixture.initialize());
afterAll(() => fixture.close());
const extensionId = "example.notes";

const seed = async (home: string, workbenchId: string, name: string) => {
  const db = await createDb({ path: join(home, "pstdio.db") });
  try {
    await db.pglite.query(
      "INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ($1,'Project','P',now(),now())",
      [workbenchId],
    );
    await db.pglite.exec(`INSERT INTO extensions(id,install_name,extension_id,display_name,source_kind,source_path,created_at,updated_at)
       VALUES ('ref','notes','example.notes','Notes','local_path','/notes',now(),now())`);
    const storage = createExtensionStorageDBService(db.db);
    const { records } = await storage.open({ owner: { workbenchId, extensionId } });
    await records.commit({
      operationId: "base",
      edits: [{ recordId: "original", replace: { title: "from old storage" } }],
    });
    await db.pglite.query('UPDATE owners SET joined=true,"after"=1 WHERE extension_id=$1', [extensionId]);
    await records.commit({ operationId: `pending-${name}`, edits: [{ recordId: name, replace: { title: name } }] });
    const resource = { projectId: workbenchId, extensionId, type: "note" };
    await createResourceLinksDBService(db.db).add({ ...resource, id: name }, [
      { ...resource, id: "original", role: "source" },
    ]);
    await storage.flushStatistics();
  } finally {
    await db.close();
  }
};

test("two verified legacy homes found and adopt the same project and both deliver unpublished edits", async () => {
  const context = await fixture.context({ accessLifetimeSeconds: 300 });
  const server = startRelay({ hostname: "127.0.0.1", port: 0 }, context);
  const root = await mkdtemp(join(tmpdir(), "upgrade-cutover-"));
  const { accountId, workbenchId } = context.scope;
  const project = { relayOrigin: server.url.origin, managerOrigin: context.managerOrigin, accountId, workbenchId };
  const closers: (() => Promise<void>)[] = [];
  try {
    const space = await createSyncSpace({
      projectId: workbenchId,
      spaceOwner: null,
      keys: [{ generation: 1, secret: Buffer.alloc(32, 7).toString("base64url") }],
    });
    const documentId = await space.documentId(extensionTransportName(extensionId, "record-stream-v2"));
    const old = createDocumentRelay({
      origin: project.relayOrigin,
      space,
      documentId,
      token: async () => context.token,
      signal: new AbortController().signal,
    });
    await old.update({ updateId: crypto.randomUUID(), blobIds: [], payload: "AA==" });
    const prepare = async (name: string) => {
      const home = join(root, name);
      const deviceId = crypto.randomUUID();
      const device = await context.manager.registerDevice({ accountId, deviceId, name, platform: "linux" });
      const access = await context.issue(device.token);
      await seed(home, workbenchId, name);
      const receipt = createLegacyBridge(project, home).document(null, documentId);
      await receipt.freeze();
      await receipt.complete(1);
      const input = {
        home,
        deviceId,
        declarations: [
          { projectId: workbenchId, extensionId, kinds: { note: { refs: "links", upgrade: { prefix: "" } } } },
        ],
        projects: [{ ...project, space }],
        release: "0.53.0",
        startedAt: 129,
      };
      expect((await prepareSqliteRelayCutover(input)).records.pending).toBe(1);
      expect((await prepareSqliteRelayCutover(input)).records.pending).toBe(1);
      const staged = join(home, "upgrade/staged");
      const db = openSqliteDatabase({ home: staged, experimental: true });
      const app = createAppRecordsServices({
        home: staged,
        deviceId,
        storageRoot: join(home, "storage"),
        local: createSqliteCoreServices(db.db),
      });
      closers.push(async () => {
        try {
          await app.records.close();
        } finally {
          db.close();
        }
      });
      const notes = app.records.forOwner({ projectId: workbenchId, ownerId: extensionId });
      expect((await notes.get(name))?.value.title).toBe(name);
      const connect = () =>
        app.records.connectSpace({
          projectId: workbenchId,
          syncSpace: space,
          origin: project.relayOrigin,
          access: async () => access,
          compact: false,
        });
      return { notes, connect };
    };
    const a = await prepare("first");
    const b = await prepare("second");
    const first = await a.connect();
    await first.synchronize();
    expect(first.status()).toMatchObject({ pending: false, needsAttention: false, downloaded: true });
    const second = await b.connect();
    await second.synchronize();
    await first.synchronize();
    expect(second.status()).toMatchObject({ pending: false, needsAttention: false, downloaded: true });
    for (const { notes } of [a, b]) {
      expect((await notes.get("original"))?.value.title).toBe("from old storage");
      for (const id of ["first", "second"]) {
        expect((await notes.get(id))?.value.title).toBe(id);
        expect(await notes.refs(id, { dir: "out" })).toEqual([{ src: id, role: "source", dst: "original" }]);
      }
    }
    await Promise.all([first.disconnect(), second.disconnect()]);
  } finally {
    await Promise.all(closers.map((close) => close()));
    await server.stop(true);
    await context.close();
    await rm(root, { recursive: true, force: true });
  }
}, 60000);
