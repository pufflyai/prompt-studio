import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { extensionTransportName } from "pst-api-contracts/extension-host";
import {
  createDb,
  createEnvironmentDBService,
  createExtensionStorageDBService,
  createResourceLinksDBService,
} from "pst-db";

import { createTransportFixture, startRelay } from "pst-relay/testing";
import { createFilesStorageService } from "pst-storage";
import { createSyncSpace } from "pst-sync/encryption";
import { createDocumentRelay } from "pst-sync/relay";
import { EventBus } from "../../features/sync/event-bus";
import { openSqliteAppDomain } from "../../open-sqlite-app-domain";
import { parseRecordSkill } from "../records-skills/values";
import { createLegacyBridge } from "../relay/legacy-bridge";
import { prepareSqliteRelayCutover } from "./preferences";

const fixture = createTransportFixture();
beforeAll(() => fixture.initialize());
afterAll(() => fixture.close());
const extensionId = "example.notes";

const skillBody = (name: string) => `# ${name}\n${"東京 ".repeat(160_000)}`;
const seed = async (home: string, workbenchId: string, name: string, after: number) => {
  const db = await createDb({ path: join(home, "pstdio.db") });
  try {
    await db.pglite.query(
      "INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ($1,'Project','P',now(),now())",
      [workbenchId],
    );
    await db.pglite.exec(`INSERT INTO extensions(id,install_name,extension_id,display_name,source_kind,source_path,created_at,updated_at)
       VALUES ('ref','notes','example.notes','Notes','local_path','/notes',now(),now())`);
    const files = createFilesStorageService(join(home, "storage"));
    const data = Buffer.from(skillBody(name));
    const file = files.writeFile(workbenchId, name, data);
    await db.pglite.query(
      "INSERT INTO skills(id,project_id,name,description,created_at,updated_at) VALUES ($1,$2,$1,'From this device',now(),now())",
      [name, workbenchId],
    );
    await db.pglite.query(
      `INSERT INTO files(id,project_id,owner,path,file_name,file_kind,storage_path,size_bytes,hash,created_at,updated_at)
      VALUES ($1,$2,$3,'SKILL.md','SKILL.md','text',$4,$5,$6,now(),now())`,
      [name, workbenchId, `skill:${name}`, file, data.length, files.computeHash(data)],
    );
    const storage = createExtensionStorageDBService(db.db);
    const { records } = await storage.open({ owner: { workbenchId, extensionId } });
    await records.commit({
      operationId: "base",
      edits: [{ recordId: "original", replace: { title: after ? "from old storage" : "older snapshot" } }],
    });
    await db.pglite.query('UPDATE owners SET joined=true,"after"=$2 WHERE extension_id=$1', [extensionId, after]);
    await records.commit({
      operationId: `pending-${name}`,
      edits: [
        { recordId: name, replace: { title: name } },
        ...(after ? [] : [{ recordId: "original", set: { "/title": "my offline title", "/extra": "offline field" } }]),
      ],
    });
    const resource = { projectId: workbenchId, extensionId, type: "note" };
    await createResourceLinksDBService(db.db).add({ ...resource, id: name }, [
      { ...resource, id: "original", role: "source" },
    ]);
    await storage.flushStatistics();
    return (await createEnvironmentDBService(db.db).get()).environmentId;
  } finally {
    await db.close();
  }
};

test("a lagging home waits for a complete device and all three SQLite homes deliver their pending edits", async () => {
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
    const prepare = async (name: string, after = 1) => {
      const home = join(root, name);
      const deviceId = await seed(home, workbenchId, name, after);
      const device = await context.manager.registerDevice({ accountId, deviceId, name, platform: "linux" });
      const access = await context.issue(device.token);
      const receipt = createLegacyBridge(project, home).document(null, documentId);
      await receipt.freeze();
      await receipt.complete(after);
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
      const app = await openSqliteAppDomain({
        home: staged,
        experimental: true,
        storageRoot: join(home, "storage"),
        eventBus: new EventBus(),
        workspaceHooks: {},
        identity: () => undefined,
        cleanup: {
          onCleanupError: (err) => {
            throw err;
          },
          onRepaired: () => {},
        },
        beforeFileWrite: async () => {
          throw new Error("No extension file mutation during cutover");
        },
      });
      closers.push(app.close);
      expect(app.deviceId).toBe(deviceId);
      const records = app.domain.recordsService;
      const notes = records.forOwner({ projectId: workbenchId, ownerId: extensionId });
      expect((await notes.get(name))?.value.title).toBe(name);
      expect(await notes.outcome(`pending-${name}`)).toEqual({ operationId: `pending-${name}`, state: "offline" });
      expect(
        await records.forOwner({ projectId: workbenchId, ownerId: "other.tool" }).outcome(`pending-${name}`),
      ).toBeUndefined();
      await expect(
        notes.commit({
          operationId: `pending-${name}`,
          edits: [{ id: name, kind: "note", replace: { title: "overwrite" } }],
        }),
      ).rejects.toThrow("operation_id_reused");
      const connect = () =>
        records.connectSpace({
          projectId: workbenchId,
          syncSpace: space,
          origin: project.relayOrigin,
          access: async () => access,
          compact: false,
        });
      const owner = { projectId: workbenchId, ownerId: "pstdio.skill-browser" };
      const skills = records.forOwner(owner);
      const readSkill = async (id: string) => {
        const item = await skills.get(`skill:${id}`);
        const entry = parseRecordSkill(item?.value).files["SKILL.md"];
        if (!entry || typeof entry === "string") throw new Error("Missing skill attachment");
        const stream = await records.forAssets(owner).read(entry.$asset);
        return new Response(stream).text();
      };
      expect(await readSkill(name)).toBe(skillBody(name));
      return { notes, connect, readSkill };
    };
    const a = await prepare("first");
    const b = await prepare("second");
    const c = await prepare("lagging", 0);
    const waiting = await c.connect();
    expect(waiting.status()).toMatchObject({ pending: true, needsAttention: true, downloaded: false });
    expect((await c.notes.get("lagging"))?.value.title).toBe("lagging");
    await waiting.disconnect();
    const first = await a.connect();
    await first.synchronize();
    expect(first.status()).toMatchObject({ pending: false, needsAttention: false, downloaded: true });
    const second = await b.connect();
    await second.synchronize();
    await first.synchronize();
    expect(second.status()).toMatchObject({ pending: false, needsAttention: false, downloaded: true });
    const third = await c.connect();
    await third.synchronize();
    await first.synchronize();
    await second.synchronize();
    expect(third.status()).toMatchObject({ pending: false, needsAttention: false, downloaded: true });
    for (const { notes, readSkill } of [a, b, c]) {
      expect((await notes.get("original"))?.value).toMatchObject({ title: "from old storage", extra: "offline field" });
      for (const id of ["first", "second", "lagging"]) {
        expect(await readSkill(id)).toBe(skillBody(id));
        expect((await notes.get(id))?.value.title).toBe(id);
        expect(await notes.refs(id, { dir: "out" })).toEqual([{ src: id, role: "source", dst: "original" }]);
      }
    }
    for (const [name, home] of [
      ["first", a],
      ["second", b],
      ["lagging", c],
    ] as const) {
      expect(await home.notes.outcome(`pending-${name}`)).toMatchObject({
        operationId: `pending-${name}`,
        state: "synced",
      });
    }
    expect(await c.notes.outcome("pending-lagging")).toMatchObject({
      state: "synced",
      dropped: [{ id: "original", path: "/title" }],
    });
    expect(await a.notes.outcome("pending-second")).toBeUndefined();
    await Promise.all([first.disconnect(), second.disconnect(), third.disconnect()]);
  } finally {
    await Promise.all(closers.map((close) => close()));
    await server.stop(true);
    await context.close();
    await rm(root, { recursive: true, force: true });
  }
}, 60000);
