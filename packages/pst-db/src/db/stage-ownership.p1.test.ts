import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb, createExtensionStorageDBService, stageSqliteCore } from "../index";
import { createSqliteCoreServices, openSqliteDatabase } from "../sqlite";

const alice = { managerOrigin: "https://manager.example/one", accountId: "alice" };
const bob = { ...alice, managerOrigin: "https://manager.example/two" };
const owner = { workbenchId: "p", extensionId: "pstdio.local-history-owners" };
const encoded = JSON.stringify([alice.managerOrigin, alice.accountId]);
const seed = async (home: string, identity: string) => {
  const db = await createDb({ path: join(home, "pstdio.db") });
  try {
    await db.pglite.exec(`INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','example','PS',now(),now()) ON CONFLICT DO NOTHING;
      INSERT INTO sessions(id,title,project_id,created_at,updated_at) VALUES ('s','Session','p',now(),now()) ON CONFLICT DO NOTHING;`);
    const service = createExtensionStorageDBService(db.db);
    await service.documents.open("records").transaction(owner, async ({ document }) => {
      document.getMap("sessions").set("s", identity);
      for (let i = 0; i < 1001; i++) document.getMap("workspaces").set(`deleted-${i}`, encoded);
    });
  } finally {
    await db.close();
  }
};

test("local private history claims survive a staged restart, including retired sources and manager paths", async () => {
  const home = await mkdtemp(join(tmpdir(), "ps-history-owner-"));
  const input = { home, startedAt: 91, release: "0.53.0" };
  try {
    await seed(home, encoded);
    await stageSqliteCore(input);
    await stageSqliteCore(input);
    const connection = openSqliteDatabase({ home: join(home, "upgrade/staged"), experimental: true });
    try {
      const history = createSqliteCoreServices(connection.db).history;
      expect(history.owner("session", "s")).toEqual({ projectId: "p", owner: alice });
      expect(history.claim("session", "s", "p", bob)).toBe(false);
      expect(history.owner("workspace", "deleted-1000")).toEqual({ projectId: "p", owner: alice });
      expect(history.claim("workspace", "deleted-1000", "p", bob)).toBe(false);
      expect(history.owner("session", "not-claimed")).toBeNull();
      connection.sqlite.run("UPDATE meta SET value=json_set(value,'$.identity',?) WHERE key=?", [
        JSON.stringify([bob.managerOrigin, bob.accountId]),
        'history:owner:["session","s"]',
      ]);
    } finally {
      connection.close();
    }
    await expect(stageSqliteCore(input)).rejects.toThrow("history source owner changed");
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 60000);

test("an invalid private history owner blocks staging without assigning the current login", async () => {
  const home = await mkdtemp(join(tmpdir(), "ps-history-invalid-"));
  try {
    await seed(home, JSON.stringify(["", "alice"]));
    await expect(stageSqliteCore({ home, startedAt: 91, release: "0.53.0" })).rejects.toThrow(
      "Invalid legacy history owner",
    );
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 60000);
