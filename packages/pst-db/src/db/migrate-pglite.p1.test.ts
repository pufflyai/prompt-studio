import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { createDb, resolvePgliteOptions } from "./connection.pglite";
import { applyPgliteMigrations, migratePglite } from "./migrate-pglite";
import { openPglite } from "./open-pglite";
import { markCurrentBaseline } from "./pglite-home-recovery";

const migrations = async (source: string[]) => {
  const root = await mkdtemp(join(tmpdir(), "migration-statements-"));
  await mkdir(join(root, "meta"));
  await writeFile(
    join(root, "meta/_journal.json"),
    JSON.stringify({
      version: "7",
      dialect: "postgresql",
      entries: source.map((_, idx) => ({
        idx,
        version: "7",
        when: idx + 1,
        tag: `migration_${idx}`,
        breakpoints: true,
      })),
    }),
  );
  for (const [index, sql] of source.entries()) await writeFile(join(root, `migration_${index}.sql`), sql);
  return root;
};

test("generated migration statements execute together and reapplying retains exact history", async () => {
  const source =
    "CREATE TABLE migration_probe (id integer PRIMARY KEY, value text NOT NULL);\n--> statement-breakpoint\nINSERT INTO migration_probe VALUES (1,'kept');";
  const folder = await migrations([source]);
  const engine = await openPglite(":memory:", await resolvePgliteOptions());
  await engine.waitReady;
  let executions = 0;
  const query = engine.query.bind(engine),
    exec = engine.exec.bind(engine),
    transaction = engine.transaction.bind(engine);
  engine.transaction = (run) =>
    transaction(async (tx) => {
      const query = tx.query.bind(tx),
        exec = tx.exec.bind(tx);
      tx.query = ((statement, ...args) => {
        if (statement.includes("migration_probe")) executions++;
        return query(statement, ...args);
      }) as typeof tx.query;
      tx.exec = ((statement) => {
        if (statement.includes("migration_probe")) executions++;
        return exec(statement);
      }) as typeof tx.exec;
      return run(tx);
    });
  try {
    await migratePglite(engine, folder);
    expect((await query("SELECT * FROM migration_probe")).rows).toEqual([{ id: 1, value: "kept" }]);
    expect((await query("SELECT hash,created_at::text FROM drizzle.__drizzle_migrations")).rows).toEqual([
      { hash: createHash("sha256").update(source).digest("hex"), created_at: "1" },
    ]);
    expect(executions).toBe(1);
    executions = 0;
    await migratePglite(engine, folder);
    expect(executions).toBe(0);
    expect((await query("SELECT count(*)::int AS count FROM drizzle.__drizzle_migrations")).rows).toEqual([
      { count: 1 },
    ]);
  } finally {
    engine.exec = exec;
    await engine.close();
    await rm(folder, { recursive: true, force: true });
  }
});

test("a failing later migration rolls back every pending schema change and history row before retry", async () => {
  const first =
    "CREATE TABLE migration_atomic (id integer PRIMARY KEY);\n--> statement-breakpoint\nINSERT INTO migration_atomic VALUES (1);";
  const failed =
    "INSERT INTO migration_atomic VALUES (2);\n--> statement-breakpoint\nINSERT INTO migration_atomic VALUES (1);";
  const folder = await migrations([first, failed]);
  const engine = await openPglite(":memory:", await resolvePgliteOptions());
  await engine.waitReady;
  try {
    await expect(migratePglite(engine, folder)).rejects.toThrow();
    expect((await engine.query("SELECT to_regclass('migration_atomic') AS table")).rows).toEqual([{ table: null }]);
    expect((await engine.query("SELECT count(*)::int AS count FROM drizzle.__drizzle_migrations")).rows).toEqual([
      { count: 0 },
    ]);
    await writeFile(join(folder, "migration_1.sql"), "INSERT INTO migration_atomic VALUES (2);");
    await migratePglite(engine, folder);
    expect((await engine.query("SELECT id FROM migration_atomic ORDER BY id")).rows).toEqual([{ id: 1 }, { id: 2 }]);
    expect((await engine.query("SELECT count(*)::int AS count FROM drizzle.__drizzle_migrations")).rows).toEqual([
      { count: 2 },
    ]);
  } finally {
    await engine.close();
    await rm(folder, { recursive: true, force: true });
  }
});

const exerciseNightlyUpgrade = async () => {
  const root = await mkdtemp(join(tmpdir(), "session-upgrade-"));
  const path = join(root, "db");
  const storageRoot = join(root, "storage");
  const segment = (value: string) => Buffer.from(value).toString("base64url");
  const digest = "a".repeat(64);
  const shared = "b".repeat(64);
  const versions = join(storageRoot, "asset-bytes", segment("p"), segment("example.tool"), "versions");
  const cache = join(storageRoot, "session-instructions", segment("p"), segment("s"), digest, "AGENTS.md");
  try {
    await mkdir(path);
    const engine = await openPglite(path, await resolvePgliteOptions());
    try {
      const history = readMigrationFiles({ migrationsFolder: join(import.meta.dirname, "../../drizzle") });
      await applyPgliteMigrations(engine, history.slice(0, 4));
      await engine.exec(`
        INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','Project','P',now(),now());
        INSERT INTO sessions(id,title,project_id,status,created_at,updated_at) VALUES
          ('s','Saved','p','queued',now(),now()), ('other','Ordinary','p','queued',now(),now()),
          ('saved','Checkpoint','p','completed',now(),now());
        INSERT INTO session_instruction_files(session_id,extension_id,asset)
          VALUES ('s','example.tool','{"sha256":"${digest}"}'), ('saved','example.tool','{"sha256":"${digest}"}');
        INSERT INTO session_queue_entries(session_id,revision,prompt,created_at,updated_at)
          VALUES ('s','r','Needs instructions',now(),now()), ('other','r','Independent',now(),now());
        INSERT INTO session_queue_entries(session_id,revision,prompt,dispatch_started_at,sender_json,created_at,updated_at)
          VALUES ('saved','r','Delivered',now(),'{"type":"user","afterTurn":0}',now(),now());
        INSERT INTO session_queue_entries(session_id,revision,prompt,attachments_json,created_at,updated_at)
          VALUES ('s','manual','  Pending note  ','[{"file_id":"attachment"}]',now(),now());
        INSERT INTO session_submissions(project_id,owner_id,extension_id,key,fingerprint,device_id,session_id,
          queue_position,status,created_at) VALUES ('p','local','example.tool','done','hash','device','s',0,'completed',now()),
          ('p','local','example.tool','pending','next','device','s',1,'queued',now()),
          ('p','local','example.tool','saved','saved','device','saved',3,'finishing_saved_completed',now());
        INSERT INTO owners(project_id,extension_id) VALUES ('p','example.tool');
        INSERT INTO records(owner_id,record_id,deleted,asset,revision)
          VALUES (1,'synced',false,'{"sha256":"${digest}","mediaType":"text/markdown","byteLength":7}','r');
        INSERT INTO asset_transfers(owner_id,operation_id,expected,created_at) VALUES
          (1,'private','{"sha256":"${digest}","mediaType":"text/markdown","byteLength":7,"sessionInstruction":true}',now()),
          (1,'pinned','{"sha256":"${shared}","retainedSessionAsset":true}',now()),
          (1,'ordinary','{"sha256":"${shared}"}',now());
      `);
    } finally {
      await engine.close();
    }
    await markCurrentBaseline(path);
    const authority = createHash("sha256")
      .update(`database:${await realpath(path)}`)
      .digest("hex");
    const receipt = join(storageRoot, "instruction-asset-removals", authority, segment("deleted"), "0.json");
    const pending = join(
      storageRoot,
      "asset-bytes",
      segment("deleted"),
      segment("example.tool"),
      "versions",
      segment(digest),
    );
    await Bun.write(pending, "retired");
    await Bun.write(
      receipt,
      JSON.stringify({
        projectId: "deleted",
        rows: [{ ownerId: 2, extensionId: "example.tool", operationId: "gone", digest, removeVersion: true }],
      }),
    );
    await Bun.write(cache, "private");
    await Bun.write(join(versions, segment(digest)), "private");
    await Bun.write(join(versions, segment(shared)), "shared");
    const malformed = join(storageRoot, "instruction-asset-removals", authority, segment("deleted"), "1.json");
    await Bun.write(malformed, "{");
    const unexpected = join(storageRoot, "session-instructions", segment("p"), segment("saved"));
    await Bun.write(unexpected, "unrelated");
    const current = await createDb({ path, storageRoot });
    try {
      const { rows } = await current.pglite.query(`
        SELECT s.title, r.key, r.status FROM sessions s JOIN session_submissions r ON r.session_id = s.id ORDER BY r.key
      `);
      expect(rows).toEqual([
        { title: "Saved", key: "done", status: "completed" },
        { title: "Saved", key: "pending", status: "failed" },
        { title: "Checkpoint", key: "saved", status: "finishing_saved_completed" },
      ]);
      expect(
        (
          await current.pglite.query(
            "SELECT prompt, dispatch_started_at IS NOT NULL AS claimed FROM session_queue_entries ORDER BY queue_position",
          )
        ).rows,
      ).toEqual([
        { prompt: "Independent", claimed: false },
        { prompt: "Delivered", claimed: true },
      ]);
      expect(
        (await current.pglite.query("SELECT operation_id FROM asset_transfers ORDER BY operation_id")).rows,
      ).toEqual([{ operation_id: "ordinary" }, { operation_id: "pinned" }, { operation_id: "private" }]);
      expect(
        (await current.pglite.query("SELECT expected FROM asset_transfers WHERE operation_id='private'")).rows,
      ).toEqual([{ expected: { sha256: digest, mediaType: "text/markdown", byteLength: 7 } }]);
      const archive = await Bun.file(`${path}-migration-exports/session-instruction-queue.jsonl`).text();
      expect(
        archive
          .trim()
          .split("\n")
          .map((line) => JSON.parse(line)),
      ).toMatchObject([
        { session_id: "s", prompt: "Needs instructions" },
        { session_id: "s", prompt: "  Pending note  ", attachments_json: [{ file_id: "attachment" }] },
      ]);
      expect(await Bun.file(receipt).exists()).toBe(false);
      expect(await Bun.file(pending).exists()).toBe(false);
      expect(await Bun.file(unexpected).text()).toBe("unrelated");
      expect(await Bun.file(cache).exists()).toBe(false);
      expect(await Bun.file(join(versions, segment(digest))).text()).toBe("private");
      expect(await Bun.file(join(versions, segment(shared))).text()).toBe("shared");
    } finally {
      await current.close();
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
};

// Reopen the real on-disk database under the same allowance as the other owner upgrades.
test(
  "nightly upgrade stops work that lost its instructions and retains ordinary work and shared assets",
  exerciseNightlyUpgrade,
  15_000,
);
