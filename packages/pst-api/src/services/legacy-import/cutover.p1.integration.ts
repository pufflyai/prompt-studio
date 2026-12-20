import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_DATA_TABLE_SETTINGS, savedViewSettingsId, savedViewsKind, views } from "@pstdio/sdk/extensions";
import { EMPTY_VIEW_FILTER } from "pst-api-contracts";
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
import { openStore } from "pstdio-records";
import { EventBus } from "../../features/sync/event-bus";
import { openSqliteAppDomain } from "../../open-sqlite-app-domain";
import { preferenceId } from "../core-records/preferences-layout";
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
    await db.pglite.query(
      `INSERT INTO board_views (id,project_id,extension_id,board_id,title,settings,filter,sort_order,is_default,created_at,updated_at)
       VALUES ($1,$2,$3,'tasks',$4,$5,$6,0,true,now(),now())`,
      [`view-${name}`, workbenchId, extensionId, name, DEFAULT_DATA_TABLE_SETTINGS, EMPTY_VIEW_FILTER],
    );
    await db.pglite.query(
      `INSERT INTO preferences(scope,scope_id,extension_id,key,sync,value,project_id,updated_at)
       VALUES ('project',$1,$2,$3,'team',$4,$1,now()),('project',$1,$2,'shared','team',$4,$1,now())`,
      [workbenchId, extensionId, `key-${name}`, JSON.stringify(name)],
    );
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
          {
            projectId: workbenchId,
            extensionId,
            kinds: { view: savedViewsKind, note: { refs: "links", upgrade: { prefix: "" } } },
          },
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
      const boardId = `${extensionId}.view.tasks`;
      const readViews = () =>
        views(notes, { kind: "view", resolve: () => ({ id: boardId, initialViews: [] }) }).list({
          kind: "view",
          id: boardId,
        });
      const preference = (key: string) =>
        app.state.manager.core.preferences.get({ scope: "project", scopeId: workbenchId, extensionId, key });
      expect((await readViews()).defaultViewId).toBe(`view-${name}`);
      expect((await preference("shared"))?.value).toBe(name);
      return { notes, connect, readSkill, readViews, preference };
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
    for (const { notes, readSkill, readViews, preference } of [a, b, c]) {
      const board = await readViews();
      expect(board.defaultViewId).toBe("view-first");
      expect(board.views.map((v) => v.title).sort()).toEqual(["first", "lagging", "second"]);
      expect((await preference("shared"))?.value).toBe("first");
      expect((await notes.get("original"))?.value).toMatchObject({ title: "from old storage", extra: "offline field" });
      for (const id of ["first", "second", "lagging"]) {
        expect((await preference(`key-${id}`))?.value).toBe(id);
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
    await Promise.all(closers.splice(0).map((close) => close()));
    // A settings conflict retains the original device's values across a cold reopen.
    const shared = `core:${preferenceId({ scope: "project", scopeId: workbenchId, extensionId, key: "shared" })}`;
    const settings = `${extensionId}:${savedViewSettingsId(`${extensionId}.view.tasks`, "view")}`;
    for (const name of ["first", "second", "lagging"]) {
      const store = openStore({
        path: join(root, name, "upgrade/staged/records", workbenchId, "project.db"),
        schema: {},
      });
      try {
        expect(store.get(shared)?.val.value).toBe("first");
        expect(store.get(settings)?.val.defaultViewId).toBe("view-first");
        expect(store.recoveredItem(shared)?.val.value).toBe(name === "first" ? undefined : name);
        expect(store.recoveredItem(settings)?.val.defaultViewId).toBe(name === "first" ? undefined : `view-${name}`);
      } finally {
        store.close();
      }
    }
  } finally {
    await Promise.all(closers.map((close) => close()));
    await server.stop(true);
    await context.close();
    await rm(root, { recursive: true, force: true });
  }
}, 60000);
