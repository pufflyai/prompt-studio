import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb, createExtensionStorageDBService } from "pstdio-db";
import { historyItemId, historyOwnerKey } from "../core-records/history/identity";
import { createPersonalHistoryStore } from "../personal-history/store";
import { privateFile } from "../records/space-file";
import { stageSqliteRecords } from "./preferences";
import { openPreferenceStage } from "./relay-verification";

const principal = { managerOrigin: "https://manager.example/one", accountId: "account", projectId: "p" };
const seed = async (home: string, workspaceId: string) => {
  const db = await createDb({ path: join(home, "pstdio.db") });
  try {
    await db.pglite.exec(`INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','example','PS',now(),now());
 INSERT INTO workspaces(id,name,project_id,workspace_shorthand,created_at,updated_at) VALUES ('w','Work','p','WS-1',now(),now());
 INSERT INTO sessions(id,title,project_id,workspace_id,created_at,updated_at) VALUES ('s','Local session','p','w',now(),now())`);
    const service = createExtensionStorageDBService(db.db);
    const deviceId = await service.logs.writerId();
    const device = { id: deviceId, name: "mine", ownerId: "account" };
    const history = createPersonalHistoryStore({
      ...principal,
      documents: service.documents,
      index: service.personalHistoryIndex,
      logs: service.logs,
    });
    const session = (
      await db.pglite.query<{ row: { id: string; created_at: string } }>(
        "select row_to_json(s) as row from sessions s where id='s'",
      )
    ).rows[0]!.row;
    const workspace = (
      await db.pglite.query<{ row: { id: string } }>("select row_to_json(w) as row from workspaces w where id='w'")
    ).rows[0]!.row;
    await history.writeRecords("workspaces", device, [{ ...workspace, anchors_json: [] }]);
    await history.writeRecords("sessions", device, [{ ...session, anchors_json: [] }]);
    await history.writeRecords("workspace_sessions", device, [
      { id: "s", session_id: "s", workspace_id: workspaceId, created_at: session.created_at },
    ]);
    await history.writeRecords("queues", device, [{ id: "s", requests: [] }]);
    await history.writeHeads(
      new Map([["s", 0]]),
      new Map([["s", { head: 0, version: "complete", format: "append-log-v1" }]]),
      new Map([["s", "append-log-v1"]]),
    );
    const pending = (
      await db.pglite.query<{ id: string }>(
        "select e.entry_id as id from log_entries e join history_rows r on r.pending_id=e.entry_id order by e.local_sequence",
      )
    ).rows.map((r) => r.id);
    await service.flushStatistics();
    return { pending, input: { home, deviceId, projects: [], release: "0.53.0", startedAt: 95 } };
  } finally {
    await db.close();
  }
};

test("workspace membership and publication checkpoints share the session while preserving pending order", async () => {
  const home = await mkdtemp(join(tmpdir(), "ps-history-projections-"));
  try {
    const { input, pending } = await seed(home, "w");
    expect(pending.length).toBe(6);
    await stageSqliteRecords(input);
    expect((await stageSqliteRecords(input)).privateHistory).toEqual({ items: 3, pending: 6 });
    const store = openPreferenceStage(join(home, "upgrade/staged"), "p", privateFile(historyOwnerKey(principal)));
    try {
      const id = `core:${historyItemId("session", input.deviceId, "s")}`;
      expect(store.get(id)?.val).toMatchObject({ workspaceId: "w", row: { workspace_id: "w" }, transcript: null });
      expect(store.pending().map((p) => p.save.id)).toEqual(pending);
      expect(store.pending()[2]!.save.changes).toMatchObject([
        { id, set: { "/workspaceId": "w", "/row/workspace_id": "w" } },
      ]);
      expect(store.pending()[5]!.save.changes).toMatchObject([{ id, set: { "/transcript": null } }]);
    } finally {
      store.close();
    }
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 60000);
test("workspace membership must agree with the session from the same device", async () => {
  const home = await mkdtemp(join(tmpdir(), "ps-history-conflict-"));
  try {
    const { input } = await seed(home, "another");
    await expect(stageSqliteRecords(input)).rejects.toThrow("Private workspace membership mismatch");
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 60000);
