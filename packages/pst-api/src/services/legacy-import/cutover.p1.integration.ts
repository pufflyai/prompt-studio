import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { savedViewSettingsId, savedViewsKind, views } from "@pstdio/sdk/extensions";
import { extensionTransportName } from "pst-api-contracts/extension-host";
import type { Records } from "pst-api-contracts/extension-kernel";
import {
  createDb,
  createEnvironmentDBService,
  createExtensionStorageDBService,
  createProjectInfoDBService,
  createResourceLinksDBService,
} from "pst-db";
import { createTransportFixture, startRelay } from "pst-relay/testing";
import { createFilesStorageService } from "pst-storage";
import { createSyncSpace } from "pst-sync/encryption";
import { coreOwnerId, projectInfoDocumentId } from "pst-sync/records";
import { createDocumentRelay, createDocumentSync } from "pst-sync/relay";
import { openStore } from "pstdio-records";
import { EventBus } from "../../features/sync/event-bus";
import { openSqliteAppDomain } from "../../open-sqlite-app-domain";
import { historyItemId, historyOwnerKey } from "../core-records/history/identity";
import { readTranscript, transcriptSchema } from "../core-records/history/transcript";
import { preferenceId } from "../core-records/preferences-layout";
import { seenPrincipal, seenRecordId } from "../core-records/seen";
import { messageEntries } from "../personal-history/log-entries";
import { createSessionLogFiles, historyNamespace } from "../personal-history/log-files";
import { createPersonalLogStreams } from "../personal-history/log-stream";
import { createHistoryReferences, historyReferenceName } from "../personal-history/references";
import { createPersonalHistoryStore } from "../personal-history/store";
import { privateFile } from "../records/space-file";
import { parseRecordSkill } from "../records-skills/values";
import { createLegacyBridge } from "../relay/legacy-bridge";
import { seedCutoverItems, skillBody } from "./cutover-items.fixture";
import { convertSqliteHome, prepareSqliteRelayCutover } from "./preferences";
import type { RecordInput } from "./record-stage";

const fixture = createTransportFixture();
beforeAll(() => fixture.initialize());
afterAll(() => fixture.close());
const extensionId = "example.notes";

const pointer = {
  type: "workspace" as const,
  id: "remote",
  device: { ownerId: "remote-owner", id: "remote-device", name: "Laptop" },
};
const seed = async (home: string, workbenchId: string, name: string, after: number) => {
  const db = await createDb({ path: join(home, "pstdio.db") });
  try {
    await db.pglite.query(
      "INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ($1,'Project','P',now(),now())",
      [workbenchId],
    );
    await db.pglite.exec(`INSERT INTO extensions(id,install_name,extension_id,display_name,source_kind,source_path,created_at,updated_at)
       VALUES ('ref','notes','example.notes','Notes','local_path','/notes',now(),now())`);
    await seedCutoverItems(db, home, workbenchId, extensionId, name);
    const storage = createExtensionStorageDBService(db.db);
    const { records } = await storage.open({ owner: { workbenchId, extensionId } });
    await records.commit({
      operationId: "base",
      edits: [{ recordId: "original", replace: { title: after ? "from old storage" : "older snapshot" } }],
    });
    await db.pglite.query('UPDATE owners SET joined=true,"after"=$2 WHERE extension_id=$1', [extensionId, after]);
    await records.commit({
      operationId: after ? `pending-${name}` : "create-lagging",
      edits: [{ recordId: name, replace: { title: name } }],
    });
    if (!after) {
      // ADR 0139 keeps the two-record save atomic. Only the separate single-record edit can share its safe field.
      await records.commit({
        operationId: "pending-atomic",
        edits: [
          { recordId: "blocked", replace: { title: "linked note" } },
          { recordId: "original", set: { "/title": "group title", "/groupOnly": true } },
        ],
      });
      await records.commit({
        operationId: `pending-${name}`,
        edits: [{ recordId: "original", set: { "/title": "my offline title", "/extra": "offline field" } }],
      });
    }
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

const bridgeDocuments = async (input: {
  home: string;
  publish: boolean;
  space: Awaited<ReturnType<typeof createSyncSpace>>;
  origin: string;
  token: string;
  bridge: ReturnType<typeof createLegacyBridge>;
}) => {
  const { home, publish, space, origin, token, bridge } = input;
  const workbenchId = space.projectId;
  const db = await createDb({ path: join(home, "pstdio.db") });
  try {
    const info = createProjectInfoDBService(db.db);
    const documents = createExtensionStorageDBService(db.db).documents.open(historyReferenceName);
    const refs = createHistoryReferences(documents, workbenchId);
    if (publish) {
      await info.write(workbenchId, { name: "From the old project" });
      await refs.set(pointer);
    }
    const readers = [];
    try {
      for (const [owner, store, key] of [
        [
          { workbenchId, extensionId: coreOwnerId },
          info.documentStore,
          JSON.stringify([coreOwnerId, projectInfoDocumentId]),
        ],
        [refs.owner, documents, historyReferenceName],
      ] as const) {
        const id = await space.documentId(key);
        const relay = createDocumentRelay({
          origin,
          space,
          documentId: id,
          token: async () => token,
          signal: new AbortController().signal,
          bridge: bridge.document(null, id),
        });
        const sync = createDocumentSync({
          space,
          owner,
          store,
          relay,
          documentId: id,
          quarantine: async () => {
            throw new Error("Unreadable legacy document");
          },
        });
        readers.push(sync);
        if (publish) await sync.synchronize();
      }
      await bridge.document(null, await space.documentId(historyReferenceName)).freeze();
      for (const reader of readers) await reader.synchronize();
      expect((await info.read(workbenchId)).name).toBe("From the old project");
      expect(await refs.get(pointer.type, pointer.id)).toEqual(pointer);
    } finally {
      for (const reader of readers) reader.close();
    }
  } finally {
    await db.close();
  }
};

const seenId = (projectId: string, id: string) =>
  seenRecordId(
    {
      resource: { projectId, extensionId, type: "note", id },
      stamp: { lineage: "notes", revision: "7" },
    },
    "notes",
  );
const verifyReopened = (root: string, workbenchId: string, userId: string) => {
  // A settings conflict retains the original device's values across a cold reopen.
  const shared = `core:${preferenceId({ scope: "project", scopeId: workbenchId, extensionId, key: "shared" })}`;
  const settings = `${extensionId}:${savedViewSettingsId(`${extensionId}.view.tasks`, "view")}`;
  for (const name of ["first", "second", "lagging"]) {
    const personalStore = openStore({
      path: join(root, name, "records", workbenchId, privateFile(userId)),
      schema: {},
    });
    try {
      const id = `core:${preferenceId({ scope: "project", scopeId: workbenchId, extensionId, key: "personal" })}`;
      for (const device of ["first", "second", "lagging"]) {
        expect(personalStore.get(`core:seen:${seenId(workbenchId, device)}`)?.val.revisions).toEqual({ [device]: "7" });
      }
      const common = `core:seen:${seenId(workbenchId, "shared")}`;
      expect(personalStore.get(common)?.val.revisions).toEqual({ second: "7" });
      expect(personalStore.recoveredItem(common)?.val.revisions).toEqual(
        name === "second" ? undefined : { [name]: "7" },
      );
      expect(personalStore.get(id)?.val.value).toBe("second");
      expect(personalStore.recoveredItem(id)?.val.value).toBe(name === "second" ? undefined : name);
    } finally {
      personalStore.close();
    }
    const store = openStore({
      path: join(root, name, "records", workbenchId, "project.db"),
      schema: {},
    });
    try {
      expect(store.get(shared)?.val.value).toBe("first");
      expect(store.get(settings)?.val.defaultViewId).toBe("view-first");
      expect(store.recoveredItem(shared)?.val.value).toBe(name === "first" ? undefined : name);
      expect(store.recoveredItem(settings)?.val.defaultViewId).toBe(name === "first" ? undefined : `view-${name}`);
      if (name === "lagging") {
        expect(store.outcome("pending-atomic")).toMatchObject({
          status: "refused",
          detail: {
            save: {
              id: "pending-atomic",
              changes: expect.arrayContaining([
                expect.objectContaining({ id: `${extensionId}:blocked`, set: { "/title": "linked note" } }),
                expect.objectContaining({
                  id: `${extensionId}:original`,
                  set: { "/title": "group title", "/groupOnly": true },
                }),
              ]),
            },
          },
        });
      }
    } finally {
      store.close();
    }
  }
};
const syncSpaces = async (workbenchId: string, accountId: string) => {
  const space = await createSyncSpace({
    projectId: workbenchId,
    spaceOwner: null,
    keys: [{ generation: 1, secret: Buffer.alloc(32, 7).toString("base64url") }],
  });
  const personal = await createSyncSpace({
    projectId: workbenchId,
    spaceOwner: accountId,
    keys: [{ generation: 1, secret: Buffer.alloc(32, 8).toString("base64url") }],
  });
  return { space, personal };
};

const publishLegacyNote = async (space: Awaited<ReturnType<typeof createSyncSpace>>, origin: string, token: string) => {
  const documentId = await space.documentId(extensionTransportName(extensionId, "record-stream-v2"));
  const old = createDocumentRelay({
    origin,
    space,
    documentId,
    token: async () => token,
    signal: new AbortController().signal,
  });
  await old.update({ updateId: crypto.randomUUID(), blobIds: [], payload: "AA==" });
  return documentId;
};

const sharedMessage = { id: "old", role: "assistant" as const, parts: [{ type: "text" as const, text: "published" }] };
const localMessages = [
  sharedMessage,
  { id: "new", role: "assistant", parts: [{ type: "text", text: "offline 東京".repeat(90000) }] },
];
const seedPrivate = async (input: {
  home: string;
  deviceId: string;
  name: string;
  space: Awaited<ReturnType<typeof createSyncSpace>>;
  project: Parameters<typeof createLegacyBridge>[0];
  token: string;
  bridge: ReturnType<typeof createLegacyBridge>;
}) => {
  const { home, deviceId, name, space, project, token, bridge } = input;
  const { accountId, workbenchId, managerOrigin } = project;
  const db = await createDb({ path: join(home, "pstdio.db") });
  try {
    const service = createExtensionStorageDBService(db.db);
    const seen = await service.open({ owner: { workbenchId, extensionId: seenPrincipal(project) } });
    await seen.records.commit({
      operationId: "ack",
      edits: [name, "shared"].map((id) => ({ recordId: seenId(workbenchId, id), set: { [`/${name}`]: "7" } })),
    });
    const history = createPersonalHistoryStore({
      projectId: workbenchId,
      managerOrigin,
      accountId,
      documents: service.documents,
      index: service.personalHistoryIndex,
      logs: service.logs,
    });
    const device = { id: deviceId, name, ownerId: accountId };
    const insert = async (id: string) => {
      const result = await db.pglite.query<{ row: Record<string, unknown> }>(
        "INSERT INTO sessions(id,title,project_id,session_file_id,created_at,updated_at) VALUES ($1,$1,$2,$3,now(),now()) RETURNING row_to_json(sessions) AS row",
        [id, workbenchId, id === "published-session" ? "transcript" : null],
      );
      await history.patchRecords("sessions", device, [{ ...result.rows[0]!.row, id, anchors_json: [] }]);
    };
    if (name === "second") {
      const id = "published-session";
      const root = join(home, "storage");
      const files = createFilesStorageService(root);
      const data = Buffer.from(JSON.stringify(localMessages));
      const path = files.writeFile(workbenchId, "transcript", data);
      await db.pglite.query(
        `INSERT INTO files(id,project_id,file_name,file_kind,storage_path,size_bytes,hash,created_at,updated_at)
      VALUES ('transcript',$1,'messages.json','session_messages',$2,$3,$4,now(),now())`,
        [workbenchId, path, data.length, files.computeHash(data)],
      );
      await insert(id);
      await history.claimLocalRecords("sessions", [id]);
      const relay = (documentId: string) =>
        createDocumentRelay({
          origin: project.relayOrigin,
          space,
          documentId,
          token: async () => token,
          signal: new AbortController().signal,
          bridge: bridge.document(accountId, documentId),
        });
      const logs = createPersonalLogStreams({
        service: service.logs,
        owner: history.owner,
        files: createSessionLogFiles(root),
        namespace: historyNamespace({ projectId: workbenchId, managerOrigin, accountId }),
      });
      const stream = await logs.open(id, deviceId, space, relay);
      await stream.store.append({ lines: messageEntries(0, sharedMessage) }, { id: "published-message" });
      await stream.sync.publish();
      const { head } = await stream.store.status();
      expect(head).toBe(1);
      await history.writeHeads(new Map([[id, head]]), new Map(), new Map([[id, "append-log-v1"]]));
      const sync = () => history.synchronizeIndex(deviceId, true, space, relay);
      await sync();
      await bridge.document(accountId, "index").freeze();
      await stream.sync.finishFrozen();
      await sync();
    }
    await insert(name);
    await service.flushStatistics();
  } finally {
    await db.close();
  }
};
const verifyConversion = async (
  home: string,
  deviceId: string,
  project: RecordInput["projects"][number],
  pending: { records: number; privateHistory: number },
) => {
  const { workbenchId, accountId } = project;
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
    projects: [project],
    privateOwner: { managerOrigin: project.managerOrigin, accountId },
    release: "0.53.0",
    startedAt: 129,
  };
  for (let attempt = 0; attempt < 2; attempt++) {
    const result = await prepareSqliteRelayCutover(input);
    expect(result.records.pending).toBe(pending.records);
    expect(result.privateHistory.pending).toBe(pending.privateHistory);
  }
  await convertSqliteHome(input);
};
const openConverted = (home: string) => {
  return openSqliteAppDomain({
    home,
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
};
const verifyNoteOutcomes = async (first: Records, second: Records, lagging: Records) => {
  for (const [name, notes] of Object.entries({ first, second, lagging })) {
    expect(await notes.outcome(`pending-${name}`)).toMatchObject({
      operationId: `pending-${name}`,
      state: "synced",
    });
  }
  expect(await lagging.outcome("pending-lagging")).toMatchObject({
    state: "synced",
    dropped: [{ id: "original", path: "/title" }],
  });
  expect(await lagging.outcome("create-lagging")).toMatchObject({ state: "synced" });
  expect(await lagging.outcome("pending-atomic")).toMatchObject({
    state: "refused",
    conflicts: [{ id: "original", path: "/title" }],
  });
  expect(await first.outcome("pending-second")).toBeUndefined();
};

test("a lagging home waits for a complete device and all three SQLite homes deliver their pending edits", async () => {
  const context = await fixture.context({ accessLifetimeSeconds: 300 });
  const server = startRelay({ hostname: "127.0.0.1", port: 0 }, context);
  const root = await mkdtemp(join(tmpdir(), "upgrade-cutover-"));
  const { accountId, workbenchId } = context.scope;
  const project = { relayOrigin: server.url.origin, managerOrigin: context.managerOrigin, accountId, workbenchId };
  const closers: (() => Promise<void>)[] = [];
  try {
    const { space, personal } = await syncSpaces(workbenchId, accountId);
    const userId = historyOwnerKey(project);
    const personalId = (key: string) => preferenceId({ scope: "project", scopeId: workbenchId, extensionId, key });
    const documentId = await publishLegacyNote(space, project.relayOrigin, context.token);
    const prepare = async (name: string, after = 1) => {
      const home = join(root, name);
      const deviceId = await seed(home, workbenchId, name, after);
      const device = await context.manager.registerDevice({ accountId, deviceId, name, platform: "linux" });
      const access = await context.issue(device.token);
      const bridge = createLegacyBridge(project, join(home, "state"));
      await seedPrivate({ home, deviceId, name, space: personal, project, token: access.token, bridge });
      const receipt = bridge.document(null, documentId);
      if (after)
        await bridgeDocuments({
          home,
          publish: name === "first",
          space,
          origin: project.relayOrigin,
          token: access.token,
          bridge,
        });
      else await receipt.freeze();
      await receipt.complete(after);
      await verifyConversion(
        home,
        deviceId,
        { ...project, space, personal },
        {
          records: after ? 1 : 3,
          privateHistory: name === "second" ? 2 : 1,
        },
      );
      const app = await openConverted(home);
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
      const privateSpace = { type: "private" as const, userId };
      const preferences = records.forOwner({ projectId: workbenchId, ownerId: "core", space: privateSpace });
      const personalValue = async (key: string) => (await preferences.get(personalId(key)))?.value.value;
      expect(await personalValue("personal")).toBe(name);
      expect(
        await records.forOwner({ projectId: workbenchId, ownerId: "core" }).get(personalId("personal")),
      ).toBeUndefined();
      const connectPrivate = () =>
        records.connectSpace({
          projectId: workbenchId,
          space: privateSpace,
          syncSpace: personal,
          origin: project.relayOrigin,
          access: async () => access,
          compact: false,
        });
      return {
        notes,
        connect,
        connectPrivate,
        deviceId,
        readMessages: async (writer: string) => {
          const item = await preferences.get(historyItemId("session", writer, "published-session"));
          const assets = records.forAssets({ projectId: workbenchId, ownerId: "core", space: privateSpace });
          const stream = readTranscript(transcriptSchema.parse(item?.value.transcript), assets);
          return new Response(stream).text();
        },
        readSession: (writer: string, id: string) => preferences.get(historyItemId("session", writer, id)),
        personalValue,
        readSkill,
        readViews,
        preference,
        core: app.state.manager.core,
      };
    };
    const a = await prepare("first");
    const b = await prepare("second");
    const c = await prepare("lagging", 0);
    const waiting = await c.connect();
    expect(waiting.status()).toMatchObject({ pending: true, needsAttention: true, downloaded: false });
    expect((await c.notes.get("lagging"))?.value.title).toBe("lagging");
    expect((await c.notes.get("blocked"))?.value.title).toBe("linked note");
    expect((await c.notes.get("original"))?.value.groupOnly).toBe(true);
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
    const privateWait = await c.connectPrivate();
    expect(privateWait.status()).toMatchObject({ needsAttention: true, downloaded: false });
    await privateWait.disconnect();
    const privateConnections = [];
    for (const device of [b, c, a]) {
      const connection = await device.connectPrivate();
      privateConnections.push(connection);
      await connection.synchronize();
      expect(connection.status()).toMatchObject({ pending: false, needsAttention: false, downloaded: true });
    }
    for (const connection of privateConnections) await connection.synchronize();
    for (const { notes, readSkill, readViews, preference, personalValue, core, readSession, readMessages } of [
      a,
      b,
      c,
    ]) {
      for (const [writer, id] of [
        [a.deviceId, "first"],
        [b.deviceId, "second"],
        [c.deviceId, "lagging"],
        [b.deviceId, "published-session"],
      ] as const) {
        expect((await readSession(writer, id))?.value.row).toMatchObject({ id, title: id });
      }
      expect((await readMessages(b.deviceId)) === JSON.stringify(localMessages)).toBe(true);
      expect(await personalValue("personal")).toBe("second");
      for (const id of ["first", "second", "lagging"]) expect(await personalValue(`personal-key-${id}`)).toBe(id);
      expect((await core.projectInfo.read(workbenchId)).name).toBe("From the old project");
      expect(await core.history.reference(workbenchId, pointer.type, pointer.id)).toEqual(pointer);
      const board = await readViews();
      expect(board.defaultViewId).toBe("view-first");
      expect(board.views.map((v) => v.title).sort()).toEqual(["first", "lagging", "second"]);
      expect((await preference("shared"))?.value).toBe("first");
      const original = await notes.get("original");
      expect(original?.value).toMatchObject({ title: "from old storage", extra: "offline field" });
      expect(original?.value).not.toHaveProperty("groupOnly");
      expect(await notes.get("blocked")).toBeUndefined();
      for (const id of ["first", "second", "lagging"]) {
        expect((await preference(`key-${id}`))?.value).toBe(id);
        expect(await readSkill(id)).toBe(skillBody(id));
        expect((await notes.get(id))?.value.title).toBe(id);
        expect(await notes.refs(id, { dir: "out" })).toEqual([{ src: id, role: "source", dst: "original" }]);
      }
    }
    await verifyNoteOutcomes(a.notes, b.notes, c.notes);
    await Promise.all(privateConnections.map((c) => c.disconnect()));
    await Promise.all([first.disconnect(), second.disconnect(), third.disconnect()]);
    await Promise.all(closers.splice(0).map((close) => close()));
    verifyReopened(root, workbenchId, userId);
  } finally {
    await Promise.all(closers.map((close) => close()));
    await server.stop(true);
    await context.close();
    await rm(root, { recursive: true, force: true });
  }
}, 60000);
