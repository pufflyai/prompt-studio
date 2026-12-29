import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { rejects } from "node:assert/strict";
import { link, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { encodeOrderedJson } from "../../services/extension-storage/ordered-sql";
import { createRecoveryFiles, prepareRecoveryBytes } from "../../services/extension-storage/recovery-files";
import { digest, inventory } from "./backup";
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
          location === "base"
            ? encodeOrderedJson({
                recordId: "example",
                value: { asset },
                deleted: false,
                lifetime: "initial",
                stamps: {},
              })
            : null,
        ],
      );
    await rejects(
      verifyReferences(db, path, {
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

test("released webview assets can share bytes only within their backed-up revision", async () => {
  const root = await mkdtemp(join(tmpdir(), "released-asset-"));
  try {
    const source = join(root, "home");
    const stage = join(root, "stage");
    const revision = join("cache", "extension-revisions", "revisions", "4a7accc141c34ee0");
    const published = join(revision, "webviews", "0");
    const view = join(published, "style.css");
    await mkdir(join(source, revision, "assets"), { recursive: true });
    await mkdir(join(source, published), { recursive: true });
    await mkdir(stage);
    await writeFile(join(source, view), "published");
    const asset = join(revision, "assets", digest(join(source, view)));
    await link(join(source, view), join(source, asset));
    await link(join(source, view), join(source, published, "shared.css"));
    const before = await inventory(source, stage);
    expect(await inventory(stage)).toEqual(before);
    await writeFile(join(stage, asset), "trial only");
    expect(await readFile(join(source, view), "utf8")).toBe("published");
    await link(join(source, view), join(root, "external"));
    await rejects(inventory(source), /outside/);
    await rm(join(root, "external"));
    await link(join(source, view), join(source, "unrelated"));
    await rejects(inventory(source), /unsupported hard links/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("backup digests cover complete files including empty and partial final blocks", async () => {
  const root = await mkdtemp(join(tmpdir(), "backup-digests-"));
  const file = join(root, "bytes");
  try {
    for (const n of [1_048_579, 0, 1, 262_144]) {
      const content = Buffer.alloc(n, 0x71);
      if (n) content[n - 1] = 0x20;
      await writeFile(file, content);
      expect(digest(file)).toEqual(new Bun.CryptoHasher("sha256").update(content).digest("hex"));
    }
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});

test.each([
  "metadata",
  "lost cursor",
  "title edit",
])("an owner with %s may upgrade without a local upload", async (scenario) => {
  const db = new Database(":memory:");
  const root = await mkdtemp(join(tmpdir(), "asset-intent-"));
  const path = join(root, "pstdio.db");
  const file = { sha256: "c".repeat(64), byteLength: 42, mediaType: "application/pdf" };
  const verify = () => verifyReferences(db, path, { version: (_, __, sha) => join(root, sha) });
  try {
    initialize(db);
    db.exec(
      "INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','example','P','2026-01-02T03:04:05Z','2026-01-02T03:04:05Z');INSERT INTO owners(project_id,extension_id) VALUES('p','example.records')",
    );
    const metadata = scenario === "metadata";
    const value = metadata ? { download: file, asset: file } : { title: "before" };
    db.run("UPDATE owners SET joined=?,epoch=?", [
      scenario === "title edit" ? 1 : 0,
      metadata ? "local:test" : "cloud-epoch",
    ]);
    db.run(
      "INSERT INTO records(owner_id,record_id,deleted,revision,value,asset) SELECT id,'r',false,'r',?,? FROM owners",
      [JSON.stringify(value), metadata ? null : JSON.stringify(file)],
    );
    await verify();
    const envelope = (path: string[], set: unknown) =>
      encodeOrderedJson({ edits: [{ recordId: "r", changes: [{ path, set }] }] });
    db.run(
      "INSERT INTO operations(owner_id,operation_id,fingerprint,touches,envelope) SELECT id,'queued','fp','[\"r\"]',? FROM owners",
      [metadata ? envelope(["value", "asset"], file) : envelope(["value", "title"], "after")],
    );
    await verify();
    for (const edit of [
      envelope([], { asset: file }),
      envelope(["asset"], file),
      envelope(["asset", "sha256"], file.sha256),
    ]) {
      db.run("UPDATE operations SET envelope=?", [edit]);
      await rejects(verify(), /ENOENT/);
    }
  } finally {
    db.close();
    await rm(root, { force: true, recursive: true });
  }
});
