import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb, createExtensionStorageDBService, createProjectInfoDBService } from "pst-db";
import { createSqliteCoreServices, openSqliteDatabase } from "pst-db/sqlite";
import { createAppRecordsServices } from "../records/service";
import { stageSqliteRecords } from "./preferences";

test("after restart an imported extension rejects downgrades, skips its current version and upgrades once", async () => {
  const home = await mkdtemp(join(tmpdir(), "upgrade-versions-"));
  try {
    const db = await createDb({ path: join(home, "pstdio.db") });
    try {
      await db.pglite.exec(`
        INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','Project','P',now(),now());
        INSERT INTO extensions(id,install_name,extension_id,display_name,source_kind,source_path,created_at,updated_at)
          VALUES ('ref','notes','example.notes','Notes','local_path','/notes',now(),now());
        INSERT INTO project_extensions(project_id,extension_ref,enabled,created_at,updated_at) VALUES ('p','ref',true,now(),now());
      `);
      const info = createProjectInfoDBService(db.db);
      await info.write("p", {
        name: "First name",
        composition: '{"panels":["notes"]}',
        dataOwners: ["missing.notes"],
        dataOwnerInventoryComplete: true,
      });
      await info.write("p", { name: "Shared name", gitRemote: "https://example.test/project.git" });
      const storage = createExtensionStorageDBService(db.db);
      const scope = { extension_instance_id: 'project-extension:["p","ref"]', scope_type: "project", scope_id: "p" };
      await storage.migrate(scope, 2, async () => {});
      await storage.migrate(scope, 4, async () => {});
      await storage.migrate({ ...scope, scope_id: "other" }, 9, async () => {});
    } finally {
      await db.close();
    }
    const input = { home, startedAt: 129, release: "0.53.0", deviceId: "device", projects: [] };
    await stageSqliteRecords(input);
    await stageSqliteRecords(input);
    const staged = join(home, "upgrade/staged");
    const connection = openSqliteDatabase({ home: staged, experimental: true });
    const local = createSqliteCoreServices(connection.db);
    const manager = createAppRecordsServices({
      home: staged,
      storageRoot: join(staged, "storage"),
      local,
      deviceId: "device",
    });
    try {
      expect(await manager.core.projectInfo.read("p")).toEqual({
        name: "Shared name",
        composition: '{"panels":["notes"]}',
        gitRemote: "https://example.test/project.git",
      });
      const project = await manager.records.forOwner({ projectId: "p", ownerId: "core" }).get("project");
      expect(project?.value).toMatchObject({ dataOwners: ["missing.notes"], dataOwnerInventoryComplete: true });
      expect(local.projects.get("p")?.name).toBe("Project");
      const storage = manager.records.forOwner({ projectId: "p", ownerId: "example.notes" });
      const previous: number[] = [];
      const upgrade = async (before: number) => {
        previous.push(before);
      };
      await expect(storage.migrate(2, upgrade)).rejects.toThrow("Cannot downgrade");
      await storage.migrate(4, upgrade);
      expect(previous).toEqual([]);
      await storage.migrate(5, upgrade);
      await storage.migrate(5, upgrade);
      expect(previous).toEqual([4]);
    } finally {
      await manager.records.close();
      connection.close();
    }
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 60000);

test("an unrecognized shared project field cannot be silently discarded by a verified import", async () => {
  const home = await mkdtemp(join(tmpdir(), "upgrade-unrecognized-project-"));
  try {
    const db = await createDb({ path: join(home, "pstdio.db") });
    try {
      await db.pglite.exec(
        "INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','Project','P',now(),now())",
      );
      const info = createProjectInfoDBService(db.db);
      await info.write("p", { name: "Known" });
      await info.documentStore.transaction({ workbenchId: "p", extensionId: "pstdio" }, async ({ document }) => {
        document.getMap("project").set("future-field", "preserve me");
      });
    } finally {
      await db.close();
    }
    const input = { home, deviceId: "device", release: "0.53.0", startedAt: 129, projects: [] };
    await expect(stageSqliteRecords(input)).rejects.toThrow("project information");
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});
