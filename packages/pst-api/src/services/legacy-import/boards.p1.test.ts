import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_DATA_TABLE_SETTINGS, savedViewsKind, views } from "@pstdio/sdk/extensions";
import { EMPTY_VIEW_FILTER, WORKSPACES_COLLECTION_ID } from "pstdio-api-contracts";
import { createDb } from "pstdio-db";
import { createSqliteCoreServices, openSqliteDatabase } from "pstdio-db/sqlite";
import { readRecordsBoardSnapshot } from "../../features/views/records-board-snapshot";
import { createAppRecordsServices } from "../records/service";
import { stageSqliteRecords } from "./preferences";

test("saved views without record owners reopen in SDK order, with the selected default and native workspace scope", async () => {
  const home = await mkdtemp(join(tmpdir(), "upgrade-boards-"));
  try {
    const db = await createDb({ path: join(home, "pstdio.db") });
    try {
      await db.pglite.exec(`
        INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','Project','P',now(),now());
        INSERT INTO extensions(id,install_name,extension_id,display_name,source_kind,source_path,created_at,updated_at)
          VALUES ('ref','notes','example.notes','Notes','local_path','/notes',now(),now());
        INSERT INTO project_extensions(project_id,extension_ref,enabled,created_at,updated_at) VALUES ('p','ref',true,now(),now());
      `);
      for (const [id, extension, board, position, selected] of [
        ["a", "example.notes", "tasks", 2, true],
        ["b", "example.notes", "tasks", 1, false],
        ["c", null, WORKSPACES_COLLECTION_ID, 0, false],
      ] as const) {
        await db.pglite.query(
          `INSERT INTO board_views
          (id,project_id,extension_id,board_id,title,settings,filter,sort_order,is_default,created_at,updated_at)
          VALUES ($1,'p',$2,$3,$4,$5,$6,$7,$8,now(),now())`,
          [id, extension, board, id.toUpperCase(), DEFAULT_DATA_TABLE_SETTINGS, EMPTY_VIEW_FILTER, position, selected],
        );
      }
    } finally {
      await db.close();
    }
    const input = {
      home,
      startedAt: 129,
      release: "0.53.0",
      deviceId: "device",
      projects: [],
      declarations: [{ projectId: "p", extensionId: "example.notes", kinds: { "saved-view": savedViewsKind } }],
    };
    await stageSqliteRecords(input);
    await stageSqliteRecords(input);
    const staged = join(home, "upgrade/staged");
    const connection = openSqliteDatabase({ home: staged, experimental: true });
    const app = createAppRecordsServices({
      home: staged,
      storageRoot: join(staged, "storage"),
      local: createSqliteCoreServices(connection.db),
      deviceId: "device",
    });
    try {
      const read = (ownerId: string, kind: string, id: string) =>
        views(app.records.forOwner({ projectId: "p", ownerId }), {
          kind,
          resolve: () => ({ id, initialViews: [] }),
        }).list({ kind: "view", id });
      const result = await read("example.notes", "saved-view", "example.notes.view.tasks");
      expect(result.defaultViewId).toBe("a");
      expect(result.views.map((v) => v.title)).toEqual(["B", "A"]);
      expect(result.views[0]?.filter).toEqual(EMPTY_VIEW_FILTER);
      expect(await read("core", "view", WORKSPACES_COLLECTION_ID)).toMatchObject({
        defaultViewId: "c",
        views: [{ title: "C" }],
      });
      const source = (await app.records.projectKinds("p")).find((k) => k.ownerId === "core" && k.kind === "view")!;
      const snapshot = await readRecordsBoardSnapshot(app.records, { ...source, projectId: "p" });
      expect(snapshot.board_views).toMatchObject([
        { extension_instance_id: null, board_id: WORKSPACES_COLLECTION_ID, title: "C" },
      ]);
      expect(snapshot.board_views[0]?.storage_kind).toBeUndefined();
      expect(snapshot.board_default_views[0]?.default_view_id).toBe(snapshot.board_views[0]?.id);
    } finally {
      await app.records.close();
      connection.close();
    }
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 60000);
