import { Database } from "bun:sqlite";
import { afterEach, expect, test } from "bun:test";
import { rejects } from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { coreOwnerId, rememberResourceNumber, resourceNumbers, resourceNumbersDocumentId } from "pst-sync/records";
import { createDocumentStorageDBService } from "../../legacy/services/extension-storage/document-storage";
import { createProjectsDBService } from "../../legacy/services/projects/projects";
import { createExtensionResourceSequencesDBService } from "../../services/extension-resource-sequences";
import { createDb as openLegacy, resolvePgliteOptions } from "../connection.pglite";
import { applyPgliteMigrations } from "../migrate-pglite";
import { openPglite } from "../open-pglite";
import { engineFile, engineIdentity } from "../pglite-home-recovery";
import { inventory } from "./backup";
import { migrateBackup } from "./migrate-backup";
import { createSqliteDb } from "./open";

const storage = {
  upload: (root: string, project: string, id: string) => join(root, "files", project, id),
  version: () => "",
  extensionHash: () => "",
  relocateRelease: async () => {},
};
const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

async function fixture(last: number, corruptJournal = false) {
  const root = await mkdtemp(join(tmpdir(), "backup-admission-"));
  roots.push(root);
  const backup = join(root, "backup");
  const path = join(backup, "pstdio.db");
  const upload = (dir: string) => storage.upload(join(dir, "storage"), "p", "saved");
  const outside = upload(root);
  await mkdir(join(root, "storage", "files", "p"), { recursive: true });
  await writeFile(outside, "other");
  await mkdir(join(backup, "storage", "files", "p"), { recursive: true });
  await writeFile(upload(backup), "local");
  await mkdir(path);
  const pg = await openPglite(path, await resolvePgliteOptions());
  try {
    await pg.waitReady;
    const journal = readMigrationFiles({ migrationsFolder: join(import.meta.dirname, "../../../drizzle") });
    await applyPgliteMigrations(pg, journal.slice(0, last + 1));
    await writeFile(join(path, engineFile), JSON.stringify(engineIdentity));
    await pg.exec(`
      INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','Saved','P',now(),now());
      INSERT INTO notifications(id,project_id,source,origin,title,body,kind,created_at,updated_at)
      VALUES('notice','p','extension','extension','Review','draft','action',now(),now())`);
    await pg.query(
      `INSERT INTO files(id,project_id,file_name,file_kind,storage_path,size_bytes,hash,created_at,updated_at)
      VALUES ('saved','p','file','upload',$1,5,$2,now(),now())`,
      [outside, createHash("sha256").update("local").digest("hex")],
    );
    if (corruptJournal) await pg.exec("UPDATE drizzle.__drizzle_migrations SET hash='invalid' WHERE id=1");
  } finally {
    await pg.close();
  }
  return { backup, output: join(root, "result"), upload, outside };
}

test.each([
  4, 3, 1,
])("0.49 backup at 000%i runs pending admission on the clone and archives retired notifications", async (last) => {
  const { backup, output, outside, upload } = await fixture(last);
  const before = await inventory(backup);
  const ready = await migrateBackup("upgrade", backup, output, storage);
  expect(await inventory(backup)).toEqual(before);
  expect(await readFile(outside, "utf8")).toBe("other");
  expect(await readFile(upload(ready), "utf8")).toBe("local");
  const path = join(ready, "pstdio.db");
  expect(JSON.parse(await readFile(join(`${path}-migration-exports`, "notifications.jsonl"), "utf8"))).toMatchObject({
    id: "notice",
    body: "draft",
  });
  const db = new Database(path, { readonly: true });
  try {
    expect(db.query("SELECT name FROM projects").values()).toEqual([["Saved"]]);
    expect(db.query("SELECT storage_path FROM files").values()).toEqual([[upload(ready)]]);
    expect(db.query("SELECT count(*) FROM session_submissions").values()).toEqual([[0]]);
    expect(
      db.query("SELECT name FROM sqlite_schema WHERE name IN ('notifications','automation_tokens')").values(),
    ).toEqual([]);
    expect(db.query("SELECT name FROM pragma_table_info('automation_runs') WHERE name='token_id'").values()).toEqual(
      [],
    );
  } finally {
    db.close();
  }
}, 60000);

test("0.49 admission cannot substitute an external upload for absent backup bytes", async () => {
  const { backup, output, upload, outside } = await fixture(4);
  await rm(upload(backup));
  await rejects(migrateBackup("upgrade", backup, output, storage), /ENOENT/);
  expect(await readFile(outside, "utf8")).toBe("other");
  expect(existsSync(join(output, "ready"))).toBe(false);
}, 60000);

test("0.49 admission refuses an unrecognized journal even with a valid engine marker", async () => {
  const { backup, output } = await fixture(4, true);
  await rejects(migrateBackup("upgrade", backup, output, storage), /migration history/);
  expect(existsSync(join(output, "ready"))).toBe(false);
}, 60000);

test("a complete schema journal still admits older number documents when converting a backup", async () => {
  const root = await mkdtemp(join(tmpdir(), "backup-numbers-"));
  roots.push(root);
  const backup = join(root, "backup");
  await mkdir(backup);
  const old = await openLegacy({ path: join(backup, "pstdio.db") });
  const resource = { extensionId: "example.items", kind: "item", prefix: "IT" };
  let projectId: string;
  try {
    const project = await createProjectsDBService(old.db).create({ name: "Numbers only" });
    projectId = project.id;
    const service = createDocumentStorageDBService(old.db);
    await service.documents
      .open(resourceNumbersDocumentId)
      .transaction({ workbenchId: projectId, extensionId: coreOwnerId }, async ({ document }) => {
        resourceNumbers(document).set("only", { id: "only", ...resource, value: 9 });
        rememberResourceNumber(document, { id: "only", ...resource, value: 19 });
      });
    await service.flushStatistics();
  } finally {
    await old.close();
  }
  const before = await inventory(backup);
  const ready = await migrateBackup("upgrade", backup, join(root, "result"), storage);
  expect(await inventory(backup)).toEqual(before);
  const next = createSqliteDb({ path: join(ready, "pstdio.db") });
  try {
    const service = createExtensionResourceSequencesDBService(next.db);
    expect((await service.identity({ ...resource, projectId, id: "only" }))?.shorthand).toBe("IT-9");
    expect(
      (await service.findByShorthand({ ...resource, projectId, shorthand: "IT-19" })).map((row) => row.id),
    ).toEqual(["only"]);
    expect((await service.allocate({ ...resource, projectId })).shorthand).toBe("IT-20");
  } finally {
    await next.close();
  }
});
