import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { openSqliteDatabase } from "./connection.sqlite";
import { credentials, projects, session_queue_entries, sessions, workspaces } from "./schemas.sqlite";

const homes: string[] = [];
const connections: Array<ReturnType<typeof openSqliteDatabase>> = [];
const home = () => {
  const value = mkdtempSync(join(tmpdir(), "pstdio-sqlite-"));
  homes.push(value);
  return value;
};
const open = (path = home()) => {
  const connection = openSqliteDatabase({ home: path, experimental: true });
  connections.push(connection);
  return connection;
};
afterEach(() => {
  for (const connection of connections.splice(0)) connection.close();
  for (const path of homes.splice(0)) rmSync(path, { recursive: true, force: true });
});
const stamp = "2026-12-10T12:00:00.000Z";
const project = { id: "p", name: "Project", shorthand: "P", created_at: stamp, updated_at: stamp };

describe("experimental local SQLite database", () => {
  test("close releases the staged database immediately even with a retained statement", () => {
    const connection = open();
    const statement = connection.sqlite.prepare("SELECT 1");
    statement.get();
    connection.close();
    renameSync(connection.path, join(connection.home, "closed.db"));
    expect(() => statement.get()).toThrow();
  });

  test("requires explicit opt-in and refuses an existing home without changing it", () => {
    const path = home();
    expect(() => openSqliteDatabase({ home: path, experimental: false })).toThrow("disabled");
    writeFileSync(join(path, "pstdio.db"), "preserve me");
    expect(() => openSqliteDatabase({ home: path, experimental: true })).toThrow("empty home");
    expect(readFileSync(join(path, "pstdio.db"), "utf8")).toBe("preserve me");
  });

  test("allows the CLI log and an idle log lock on first open, without adopting other files", () => {
    const path = home();
    const log = join(path, "logs.jsonl");
    writeFileSync(log, "startup\n");
    mkdirSync(`${log}.lock`);
    open(path);
    expect(readFileSync(log, "utf8")).toBe("startup\n");

    const directory = home();
    mkdirSync(join(directory, "logs.jsonl"));
    expect(() => open(directory)).toThrow("empty home");
    const occupied = home();
    mkdirSync(join(occupied, "logs.jsonl.lock"));
    writeFileSync(join(occupied, "logs.jsonl.lock", "other"), "unrelated");
    expect(() => open(occupied)).toThrow("empty home");
    const legacy = home();
    writeFileSync(join(legacy, "logs.jsonl"), "startup");
    mkdirSync(join(legacy, "storage"));
    expect(() => open(legacy)).toThrow("empty home");
  });

  test("opens the local core with durable constraints", () => {
    const connection = open();
    const tables = connection.sqlite
      .query<{ name: string }, []>(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name != '__drizzle_migrations'",
      )
      .all()
      .map(({ name }) => name)
      .sort();
    expect(tables).toEqual([
      "credentials",
      "device_preferences",
      "extensions",
      "files",
      "meta",
      "project_extensions",
      "projections",
      "projects",
      "schedule_cursors",
      "session_queue_entries",
      "session_submissions",
      "sessions",
      "workspaces",
    ]);
    expect(connection.sqlite.query("PRAGMA journal_mode").get()).toEqual({ journal_mode: "wal" });
    expect(connection.sqlite.query("PRAGMA synchronous").get()).toEqual({ synchronous: 2 });
    expect(connection.sqlite.query("PRAGMA foreign_keys").get()).toEqual({ foreign_keys: 1 });
    expect(() =>
      connection.db
        .insert(sessions)
        .values({ id: "s", title: "Missing project", project_id: "missing", created_at: stamp, updated_at: stamp })
        .run(),
    ).toThrow();
  });

  test("persists booleans and JSON, rejects duplicate global credentials, and never reuses queue positions", () => {
    const connection = open();
    const db = connection.db;
    db.insert(projects).values(project).run();
    db.insert(workspaces)
      .values({
        id: "w",
        project_id: "p",
        name: "Workspace",
        workspace_shorthand: "WS-1",
        is_default: true,
        provider_params_json: { branch: "main" },
        created_at: stamp,
        updated_at: stamp,
      })
      .run();
    expect(db.select().from(workspaces).get()).toMatchObject({
      is_default: true,
      provider_params_json: { branch: "main" },
    });
    db.insert(sessions)
      .values({
        id: "s",
        title: "Session",
        project_id: "p",
        workspace_id: "w",
        params_json: { model: "test", allowed: true },
        created_at: stamp,
        updated_at: stamp,
      })
      .run();
    const queue = () =>
      db
        .insert(session_queue_entries)
        .values({
          session_id: "s",
          prompt: "Continue",
          revision: crypto.randomUUID(),
          created_at: stamp,
          updated_at: stamp,
        })
        .returning()
        .get()!;
    const first = queue();
    db.delete(session_queue_entries).where(eq(session_queue_entries.queue_position, first.queue_position)).run();
    expect(queue().queue_position).toBeGreaterThan(first.queue_position);
    const credential = {
      extension_id: "tool",
      contribution_id: "api",
      provider: "https://example.test",
      auth_type: "bearer" as const,
      secret_ref: "ref",
      created_at: stamp,
      updated_at: stamp,
    };
    db.insert(credentials)
      .values({ id: "c1", ...credential })
      .run();
    expect(() =>
      db
        .insert(credentials)
        .values({ id: "c2", ...credential })
        .run(),
    ).toThrow();
    connection.close();
    const reopened = open(connection.home);
    expect(reopened.db.select().from(sessions).get()?.params_json).toEqual({ model: "test", allowed: true });
    reopened.db.delete(projects).where(eq(projects.id, "p")).run();
    expect(reopened.db.select().from(workspaces).all()).toEqual([]);
    expect(reopened.db.select().from(session_queue_entries).all()).toEqual([]);
  });

  test("keeps one writer and rolls back a failed multi-row write", () => {
    const connection = open();
    expect(() => openSqliteDatabase({ home: connection.home, experimental: true })).toThrow("in use");
    expect(() =>
      connection.db.transaction(
        (tx) => {
          tx.insert(projects).values(project).run();
          tx.insert(sessions)
            .values({ id: "s", title: "Invalid", project_id: "missing", created_at: stamp, updated_at: stamp })
            .run();
        },
        { behavior: "immediate" },
      ),
    ).toThrow();
    expect(connection.db.select().from(projects).all()).toEqual([]);
  });
});

test("a killed writer leaves committed rows durable and releases ownership", async () => {
  const path = home();
  const modulePath = join(import.meta.dirname, "connection.sqlite.ts");
  const schemaPath = join(import.meta.dirname, "schemas.sqlite.ts");
  const script = `import { openSqliteDatabase } from ${JSON.stringify(modulePath)}; import { projects } from ${JSON.stringify(schemaPath)}; const connection = openSqliteDatabase({home: ${JSON.stringify(path)}, experimental: true}); connection.db.insert(projects).values(${JSON.stringify(project)}).run(); console.log("committed"); setInterval(() => {}, 1000);`;
  const child = Bun.spawn([process.execPath, "--eval", script], { stdout: "pipe", stderr: "pipe" });
  try {
    const ready = await child.stdout.getReader().read();
    expect(new TextDecoder().decode(ready.value)).toContain("committed");
    child.kill("SIGKILL");
    await child.exited;
    const connection = open(path);
    expect(connection.db.select().from(projects).get()?.name).toBe("Project");
  } finally {
    child.kill();
    await child.exited;
  }
});
