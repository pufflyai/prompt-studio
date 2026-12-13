import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { resolvePgliteOptions } from "./connection.pglite";
import { applyPgliteMigrations, migratePglite } from "./migrate-pglite";
import { openPglite } from "./open-pglite";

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

test("upgrading the December 13 nightly preserves session history and durable receipts", async () => {
  const migrationsFolder = join(import.meta.dirname, "../../drizzle");
  const history = readMigrationFiles({ migrationsFolder });
  const engine = await openPglite(":memory:", await resolvePgliteOptions());
  try {
    await applyPgliteMigrations(engine, history.slice(0, 4));
    await engine.exec(`
      INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','Project','P',now(),now());
      INSERT INTO sessions(id,title,project_id,created_at,updated_at) VALUES ('s','Saved','p',now(),now());
      INSERT INTO session_instruction_files(session_id,extension_id,asset) VALUES ('s','example.tool','{}');
      INSERT INTO session_submissions(project_id,owner_id,extension_id,key,fingerprint,device_id,session_id,
        queue_position,status,created_at) VALUES ('p','local','example.tool','task','hash','device','s',1,'completed',now());
    `);
    await migratePglite(engine, migrationsFolder);
    const { rows } = await engine.query(`
      SELECT s.title, r.key, r.status FROM sessions s JOIN session_submissions r ON r.session_id = s.id
    `);
    expect(rows).toEqual([{ title: "Saved", key: "task", status: "completed" }]);
    expect((await engine.query("SELECT to_regclass('public.session_instruction_files') AS retired")).rows).toEqual([
      { retired: null },
    ]);
  } finally {
    await engine.close();
  }
});
