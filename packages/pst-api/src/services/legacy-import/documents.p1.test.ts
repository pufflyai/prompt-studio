import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb, createExtensionStorageDBService } from "pst-db";
import { createSqliteCoreServices, openSqliteDatabase } from "pst-db/sqlite";
import { createSyncSpace } from "pst-sync/encryption";
import { saveTextDocument, seedTextDocument } from "pst-sync/text";
import { mergeText } from "pstdio-records";
import * as Y from "yjs";
import { recordProjectionId } from "../record-storage/projection-checkpoint";
import { prepareSqliteRelayCutover, stageSqliteRecords } from "./preferences";
import { openPreferenceStage } from "./relay-verification";

const owner = { workbenchId: "p", extensionId: "example.notes" };
const fileId = "b".repeat(64);
const input = { startedAt: 129, release: "0.53.0", deviceId: "device", projects: [] };
const project = "INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','Project','P',now(),now())";
const target = { fileRendererId: "example.notes.view.document", resource: undefined };
const seed = async (home: string, divergent: boolean) => {
  const db = await createDb({ path: join(home, "pstdio.db") });
  const editor = new Y.Doc();
  try {
    await db.pglite.exec(project);
    const storage = createExtensionStorageDBService(db.db);
    const source = storage.openNativeTextDocument({ owner, fileId });
    await source.seed("first\nlast");
    const { state } = await source.snapshot();
    if (divergent) await seedTextDocument(editor, "first\nlast");
    else Y.applyUpdate(editor, state);
    const room = await storage.nativeRooms.create({
      owner,
      documentKey: fileId,
      target,
      state: Y.encodeStateAsUpdate(editor),
    });
    const before = Y.encodeStateVector(editor);
    saveTextDocument(editor, "FIRST\nlast");
    await storage.nativeRooms.apply({ owner, roomId: room.id, update: Y.encodeStateAsUpdate(editor, before) });
    await source.save("first\nLAST");
    const tail = Y.encodeStateVector(editor);
    saveTextDocument(editor, "FIRST!\nlast");
    return Buffer.from(Y.encodeStateAsUpdate(editor, tail)).toString("base64");
  } finally {
    editor.destroy();
    await db.close();
  }
};

test("a standalone document folds its editor room and source, retains causal history, and resumes", async () => {
  const home = await mkdtemp(join(tmpdir(), "upgrade-docs-"));
  try {
    const next = await seed(home, false);
    await stageSqliteRecords({ ...input, home });
    await stageSqliteRecords({ ...input, home });
    const store = openPreferenceStage(join(home, "upgrade/staged"), "p", "project.db");
    try {
      const doc = store.get(`example.notes:document:${fileId}`);
      expect(doc?.val).toMatchObject({ text: "FIRST\nLAST", target: { fileRendererId: target.fileRendererId } });
      expect(store.meta().legacy?.localOnlyKinds).toContain("example.notes/document");
      expect(mergeText([doc!.texts!["/text"], next]).text).toBe("FIRST!\nLAST");
      expect(store.meta().legacy?.localItems).toBe(1);
    } finally {
      store.close();
    }
    const db = await createDb({ path: join(home, "pstdio.db") });
    try {
      const storage = createExtensionStorageDBService(db.db);
      expect(await storage.openNativeTextDocument({ owner, fileId }).read()).toBe("first\nLAST");
    } finally {
      await db.close();
    }
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 60000);

test("matching rendered bytes cannot substitute for the editor room's original history", async () => {
  const home = await mkdtemp(join(tmpdir(), "upgrade-incompatible-docs-"));
  try {
    await seed(home, true);
    await expect(stageSqliteRecords({ ...input, home })).rejects.toThrow("editor history");
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 60000);

test.each([false, true])("native field and editor updates use one record, with joined=%p", async (joined) => {
  const home = await mkdtemp(join(tmpdir(), "upgrade-native-fields-"));
  const editor = new Y.Doc();
  try {
    const db = await createDb({ path: join(home, "pstdio.db") });
    try {
      await db.pglite.exec(
        project +
          `;
       INSERT INTO extensions(id,install_name,extension_id,display_name,source_kind,source_path,created_at,updated_at)
       VALUES ('ref','notes','example.notes','Notes','local_path','/notes',now(),now())`,
      );
      const storage = createExtensionStorageDBService(db.db);
      const { records } = await storage.open({ owner });
      await records.commit({
        operationId: "create",
        edits: [{ recordId: "ticket", replace: { title: "Title", body: "first" } }],
      });
      await records.bindText({ recordId: "ticket", field: "/body", documentKey: fileId });
      const source = storage.openNativeTextDocument({ owner, fileId });
      await source.save("updated");
      const { state, generation } = await source.snapshot();
      await storage.nativeFileProjections.initialize({
        owner,
        documentKey: fileId,
        state,
        projectionKey: JSON.stringify(["workspace-file", home, "ticket.md"]),
      });
      const room = await storage.nativeRooms.create({ owner, documentKey: fileId, state, generation, target });
      Y.applyUpdate(editor, state);
      const before = Y.encodeStateVector(editor);
      saveTextDocument(editor, "updated in room");
      await storage.nativeRooms.apply({ owner, roomId: room.id, update: Y.encodeStateAsUpdate(editor, before) });
      if (joined) await db.pglite.exec('UPDATE owners SET joined=true,"after"=1');
      await storage.flushStatistics();
    } finally {
      await db.close();
    }
    const space = await createSyncSpace({
      projectId: "p",
      spaceOwner: null,
      keys: [{ generation: 1, secret: Buffer.alloc(32, 7).toString("base64url") }],
    });
    const options = {
      home,
      ...input,
      projects: joined
        ? [
            {
              workbenchId: "p",
              accountId: "account",
              managerOrigin: "https://manager.example",
              relayOrigin: "https://relay.example",
              space,
            },
          ]
        : [],
      declarations: [
        {
          projectId: "p",
          extensionId: owner.extensionId,
          kinds: { note: { text: ["/body"], upgrade: { prefix: "" } } },
        },
      ],
    };
    await stageSqliteRecords(options);
    const result = await (joined ? prepareSqliteRelayCutover : stageSqliteRecords)(options);
    expect(result.records.pending).toEqual(joined ? 1 : 0);
    const connection = openSqliteDatabase({ home: join(home, "upgrade/staged"), experimental: true });
    try {
      const id = recordProjectionId({
        owner: { projectId: "p", ownerId: "example.notes" },
        itemId: "ticket",
        textPath: "/body",
        root: home,
        path: "ticket.md",
      });
      expect(createSqliteCoreServices(connection.db).projections.get("p", id)?.path).toBe("ticket.md");
    } finally {
      connection.close();
    }
    const store = openPreferenceStage(join(home, "upgrade/staged"), "p", "project.db");
    try {
      const doc = store.get("example.notes:ticket")!;
      expect(doc.val).toEqual({ title: "Title", body: "updated in room" });
      expect(mergeText([doc.texts!["/body"]]).text).toBe(joined ? "updated" : "updated in room");
      if (joined) {
        const draft = store.pending()[0]!.save.changes[0]!.text!["/body"];
        expect(mergeText([doc.texts!["/body"], draft]).text).toBe("updated in room");
      }
      expect(store.get(`example.notes:document:${fileId}`)).toBeUndefined();
    } finally {
      store.close();
    }
  } finally {
    editor.destroy();
    await rm(home, { recursive: true, force: true });
  }
}, 60000);
