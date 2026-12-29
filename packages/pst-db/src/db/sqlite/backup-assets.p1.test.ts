import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { rejects } from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { encodeOrderedJson } from "../../services/extension-storage/ordered-sql";
import { createRecoveryFiles, prepareRecoveryBytes } from "../../services/extension-storage/recovery-files";
import { initialize } from "./schema";
import { verifyReferences } from "./verify-references";

test.each([
  "recovery",
  "deleted",
  "base",
])("missing bytes referenced only by %s block publication", async (location) => {
  const root = await mkdtemp(join(tmpdir(), "rollback-asset-"));
  const path = join(root, "pstdio.db");
  const db = new Database(path);
  try {
    initialize(db);
    db.exec(
      "INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','example','P','2026-01-02T03:04:05Z','2026-01-02T03:04:05Z');INSERT INTO owners(project_id,extension_id) VALUES('p','example.records')",
    );
    const asset = { sha256: "a".repeat(64), mediaType: "text/plain", byteLength: 4 };
    if (location === "recovery") {
      const files = createRecoveryFiles(`${path}-recovery`);
      const point = await files.put(
        "p",
        1,
        await prepareRecoveryBytes({ records: gzipSync(JSON.stringify([{ asset }])), metadata: gzipSync("{}") }),
      );
      db.run("INSERT INTO recovery_points VALUES('p',1,'2026-01-02T03:04:05Z')");
      db.run(
        "INSERT INTO recovery_point_owners(project_id,hours,owner_id,revision,sha256,bytes) SELECT 'p',1,id,1,?,? FROM owners",
        [point.sha256, point.bytes],
      );
    } else
      db.run(
        "INSERT INTO records(owner_id,record_id,deleted,revision,asset,base) SELECT id,'example',true,'r',?,? FROM owners",
        [
          location === "deleted" ? JSON.stringify(asset) : null,
          location === "base" ? encodeOrderedJson({ asset }) : null,
        ],
      );
    await rejects(
      verifyReferences(db, path, {
        upload: () => "",
        extensionHash: () => "",
        version: (_, owner, sha) => {
          expect(owner.extensionId).toBe("example.records");
          expect(sha).toBe(asset.sha256);
          return join(root, sha);
        },
      }),
      /ENOENT/,
    );
  } finally {
    db.close();
    await rm(root, { recursive: true, force: true });
  }
});
