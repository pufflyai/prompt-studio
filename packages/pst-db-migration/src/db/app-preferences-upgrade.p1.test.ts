import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { createEnvironmentDBService } from "../legacy/services/environment/environment";
import { createDocumentStorageDBService } from "../legacy/services/extension-storage/document-storage";
import { withOrderedOwner } from "../legacy/services/extension-storage/ordered-journal";
import { createOrderedLogStore } from "../legacy/services/extension-storage/ordered-log-store";
import { createPersonalHistoryIndex } from "../legacy/services/extension-storage/personal-history-index";
import { createSettingsDBService } from "../legacy/services/settings/settings";
import { createDb } from "./connection.pglite";
import { applyPgliteMigrations } from "./migrate-pglite";
import { restoreReleasedPreferenceTables } from "./preference-upgrade.fixture";

test("upgrading preserves device identity and global settings without replaying old values on reopen", async () => {
  const root = await mkdtemp(join(tmpdir(), "app-preferences-upgrade-"));
  const path = join(root, "database");
  let connection: Awaited<ReturnType<typeof createDb>> | undefined;
  try {
    connection = await createDb({ path });
    const stamp = "2026-11-20T00:00:00.000Z";
    await connection.pglite.query(
      "INSERT INTO projects (id,name,shorthand,created_at,updated_at) VALUES ('saved-project','Saved','SAVE',$1,$1)",
      [stamp],
    );
    const owner = { workbenchId: "saved-project", extensionId: "private-alice" };
    const address = { owner, name: "activity", scope: "project", stream: "laptop", writerId: "laptop" };
    const logs = createOrderedLogStore(connection.db, address);
    const entry = await logs.append({ text: "日本語 😀" }, { id: "pending" });
    const delivery = {
      envelope: { updateId: "retained-retry", payload: "AAEC/w==", blobIds: ["saved-blob"] },
      blobs: [{ blobId: "saved-blob", bytes: "AP8=", children: [] }],
    };
    await logs.prepare(entry.id, delivery);
    const history = createPersonalHistoryIndex(connection.db);
    const delta = { deviceId: "laptop", kind: "sessions", id: "saved", value: { id: "saved", title: "Kept" } };
    await history.apply(owner, "retained-cursor", [delta]);
    await history.markMigrated(owner);
    const recordInput = {
      operationId: "saved-operation",
      edits: [{ recordId: "saved-record", replace: { title: "日本語 😀", bytes: "\u0000" } }],
    };
    await createDocumentStorageDBService(connection.db).open({ owner }).records.commit(recordInput);
    await restoreReleasedPreferenceTables(connection);
    await connection.pglite.query(
      `INSERT INTO notifications (id, project_id, source, origin, source_extension_id, title, body, kind, created_at, updated_at)
       VALUES ('old-notice', 'saved-project', 'extension', 'extension', 'private-alice', 'Review', 'draft', 'action', $1, $1)`,
      [stamp],
    );
    await connection.pglite.query("INSERT INTO settings VALUES ('global', true, true, 3, $1, $1)", [stamp]);
    await connection.pglite.query("INSERT INTO local_environment VALUES ('local', 'retained-device')");
    await connection.close();
    connection = await createDb({ path });
    const assertStorage = async () => {
      const archive = await readFile(join(`${path}-migration-exports`, "notifications.jsonl"), "utf8");
      expect(JSON.parse(archive)).toMatchObject({
        id: "old-notice",
        project_id: "saved-project",
        source_extension_id: "private-alice",
        body: "draft",
      });
      const restored = createOrderedLogStore(connection!.db, address);
      expect(await restored.pending(10)).toEqual([{ entry, delivery: undefined }]);
      const restoredHistory = createPersonalHistoryIndex(connection!.db);
      expect(await restoredHistory.read(owner, "sessions")).toEqual([delta.value]);
      expect(await restoredHistory.cursor(owner)).toBeNull();
      expect(await restoredHistory.migrated(owner)).toBe(true);
      const records = createDocumentStorageDBService(connection!.db).open({ owner }).records;
      expect((await records.read("saved-record")).value).toEqual(recordInput.edits[0]!.replace);
      expect(await withOrderedOwner(connection!.db, owner, (journal) => journal.pending())).toEqual([]);
      await records.commit(recordInput);
      expect(await withOrderedOwner(connection!.db, owner, (journal) => journal.pending())).toEqual([]);
    };
    await assertStorage();
    const store = createSettingsDBService(connection.db);
    expect(await store.get()).toMatchObject({
      id: "global",
      created_at: stamp,
      updated_at: stamp,
      teams_enabled: false,
      managed_extensions_enabled: false,
    });
    expect(await createEnvironmentDBService(connection.db).get()).toEqual({ environmentId: "retained-device" });
    await store.update({
      teams_enabled: true,
      managed_extensions_enabled: true,
    });
    await connection.close();
    connection = await createDb({ path });
    await assertStorage();
    expect(await createSettingsDBService(connection.db).get()).toMatchObject({
      id: "global",
      created_at: stamp,
      teams_enabled: true,
      managed_extensions_enabled: true,
    });
    expect(await createEnvironmentDBService(connection.db).get()).toEqual({ environmentId: "retained-device" });
  } finally {
    await connection?.close();
    await rm(root, { recursive: true, force: true });
    await rm(`${path}-index-nodes`, { recursive: true, force: true });
  }
}, 15_000);

test("upgrade retires only host settings and normalizes existing worktrees", async () => {
  const engine = new PGlite();
  try {
    const migrations = readMigrationFiles({ migrationsFolder: join(import.meta.dirname, "../../drizzle") });
    await applyPgliteMigrations(engine, migrations.slice(0, 5));
    const stamp = "2026-11-20T00:00:00.000Z";
    await engine.query(
      "INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('saved-project','Saved','SAVE',$1,$1)",
      [stamp],
    );
    await engine.query(
      "INSERT INTO workspaces(id,project_id,name,workspace_shorthand,provider_id,created_at,updated_at) VALUES ('old-tree','saved-project','old','WS-1','pstdio.git-workspaces.workspace-type.git',$1,$1)",
      [stamp],
    );
    await engine.query(
      "INSERT INTO preferences(scope,scope_id,extension_id,key,sync,value,updated_at) VALUES ('global','global','','max_concurrent_sessions','device','3',$1),('global','global','test.extension','max_concurrent_sessions','device','4',$1)",
      [stamp],
    );
    await applyPgliteMigrations(engine, migrations);
    expect((await engine.query("SELECT provider_id FROM workspaces WHERE id='old-tree'")).rows).toEqual([
      { provider_id: "pstdio.worktree" },
    ]);
    expect(
      (await engine.query("SELECT extension_id FROM preferences WHERE key='max_concurrent_sessions'")).rows,
    ).toEqual([{ extension_id: "test.extension" }]);
    expect(
      (
        await engine.query(
          "select to_regclass('public.notifications') as inbox,to_regclass('public.automation_tokens') as tokens",
        )
      ).rows,
    ).toEqual([{ inbox: null, tokens: null }]);
  } finally {
    await engine.close();
  }
}, 15000);
