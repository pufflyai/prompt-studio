import { Database } from "bun:sqlite";
import { chmodSync } from "node:fs";
import { dirname, join } from "node:path";
import { type BunSQLiteDatabase, drizzle } from "drizzle-orm/bun-sqlite";
import { migrate } from "drizzle-orm/bun-sqlite/migrator";
import journal from "../../drizzle/meta/_journal.json" with { type: "file" };
import { isExperimentalSqliteEnabled } from "../provider";
import { attachDatabaseAuthority } from "./database-authority";
import { prepareInboxRetirement } from "./retire-inbox";
import * as schema from "./schemas.sqlite";
import { admitSqliteHome, canonicalSqliteHome, inspectSqliteHome, lockSqliteHome } from "./sqlite-home";

export type SqliteDbClient = BunSQLiteDatabase<typeof schema>;

export const openSqliteDatabase = (options: { home: string; experimental?: boolean }) => {
  if (!(options.experimental ?? isExperimentalSqliteEnabled()))
    throw new Error("Experimental SQLite is disabled; explicitly opt in on an empty home.");
  const home = canonicalSqliteHome(options.home);
  inspectSqliteHome(home);
  const release = lockSqliteHome(home);
  let sqlite: Database | undefined;
  try {
    admitSqliteHome(home);
    const path = home === ":memory:" ? home : join(home, "app.db");
    sqlite = new Database(path, { create: true, strict: true });
    sqlite.exec(
      "PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 0",
    );
    sqlite.function("pstdio_lower", { deterministic: true }, (value) =>
      typeof value === "string" ? value.toLowerCase() : null,
    );
    const db = drizzle(sqlite, { schema });
    attachDatabaseAuthority(db, path);
    // Bun keeps embedded SQL next to the journal even when it bundles this module into another chunk.
    prepareInboxRetirement(sqlite, path);
    migrate(db, { migrationsFolder: dirname(dirname(String(journal))) });
    if (path !== ":memory:") chmodSync(path, 0o600);
    const opened = sqlite;
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      try {
        // Finalize outstanding Drizzle statements before Windows moves the staged database.
        opened.close(true);
      } finally {
        release();
      }
    };
    return { home, path, sqlite: opened, db, close };
  } catch (error) {
    try {
      sqlite?.close(true);
    } finally {
      release();
    }
    throw error;
  }
};
