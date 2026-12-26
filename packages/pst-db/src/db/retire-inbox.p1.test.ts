import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { openSqliteDatabase } from "./connection.sqlite";

test("a previous SQLite home archives its inbox privately before retiring credentials", async () => {
  const home = await mkdtemp(join(tmpdir(), "pst-inbox-"));
  try {
    const previous = openSqliteDatabase({ home, experimental: true });
    previous.close();
    const path = join(home, "app.db");
    await rm(path);
    const sqlite = new Database(path);
    try {
      sqlite.exec("CREATE TABLE __drizzle_migrations(id INTEGER PRIMARY KEY,hash TEXT NOT NULL,created_at INTEGER)");
      const migrations = readMigrationFiles({ migrationsFolder: join(import.meta.dirname, "../../drizzle") });
      for (const migration of migrations.slice(0, 5)) {
        sqlite.exec(migration.sql.join("\n"));
        sqlite.run("INSERT INTO __drizzle_migrations (hash,created_at) VALUES (?,?)", [
          migration.hash,
          migration.folderMillis,
        ]);
      }
      sqlite.exec(`INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','Records','PS','now','now');
        INSERT INTO notifications(id,project_id,source,origin,title,kind,created_at,updated_at)
        VALUES ('n','p','fixture','local','Previous inbox','info','now','now');
        INSERT INTO automation_tokens(id,name,created_by,token_prefix,token_digest,project_id,command_scopes_json,expires_at,created_at)
        VALUES ('a','runner','test','example','private-digest','p','[]','later','now');`);
    } finally {
      sqlite.close();
    }
    const current = openSqliteDatabase({ home, experimental: true });
    current.close();
    const archive = await Bun.file(join(home, "app.db-migration-exports", "notifications.jsonl")).text();
    expect(JSON.parse(archive)).toMatchObject({ id: "n", title: "Previous inbox" });
    expect(archive).not.toContain("private-digest");
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});
