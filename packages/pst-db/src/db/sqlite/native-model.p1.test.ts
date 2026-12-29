import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readRetainedOperation } from "../../legacy/services/extension-storage/retained-operations";
import { createOperationRetentionFixture } from "../../services/extension-storage/operation-retention.fixture";
import { pruneSettledOperations } from "../../services/extension-storage/prune-operations";
import { createDb as createLegacyDb } from "../connection.pglite";
import { migrateBackup } from "./migrate-backup";
import { initialize } from "./schema";
import { installed_extension_sources, project_extensions } from "./tables";

test("resource numbers derive their display key, preserve aliases and enforce one claim per resource", () => {
  const db = new Database(":memory:");
  try {
    initialize(db);
    const add = db.prepare(
      "INSERT INTO resource_numbers(project_id,resource_id,extension_id,kind,prefix,value) VALUES ('p',?,'org.example','item','CASE-ID',?)",
    );
    add.run("a", 2);
    add.run("a", 1);
    add.run("b", 1);
    expect(db.query("SELECT shorthand FROM resource_numbers WHERE resource_id='a' ORDER BY value").values()).toEqual([
      ["CASE-ID-1"],
      ["CASE-ID-2"],
    ]);
    expect(() => add.run("a", 2)).toThrow();
    expect(() => db.run("UPDATE resource_numbers SET shorthand='OTHER-1'")).toThrow();
  } finally {
    db.close();
  }
});

test("rollback preserves exact retry evidence after SQLite has pruned a settled save", async () => {
  const root = await mkdtemp(join(tmpdir(), "rollback-retry-"));
  try {
    const source = join(root, "home");
    await mkdir(source);
    const operationId = "settled";
    const f = await createOperationRetentionFixture(join(source, "pstdio.db"));
    try {
      await f.db.delete(project_extensions);
      await f.db.delete(installed_extension_sources);
      await f.records.commit({ operationId, edits: [{ recordId: "r", replace: { title: "keep" } }] });
      await f.sync.synchronize();
      expect(await pruneSettledOperations(f.db, f.owner, new Date(Date.now() + 8 * 86400000))).toBe(1);
    } finally {
      await f.close();
    }
    const ready = await migrateBackup("rollback", source, join(root, "rollback"), {
      upload: () => "",
      version: () => "",
      extensionHash: () => "",
      relocateRelease: async () => {},
    });
    const legacy = await createLegacyDb({ path: join(ready, "pstdio.db") });
    try {
      const retained = await legacy.db.transaction((tx) => readRetainedOperation(tx, f.owner, operationId));
      expect(retained?.operation_id).toBe(operationId);
      expect(retained?.receipt_indexed).toBe(true);
    } finally {
      await legacy.close();
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
