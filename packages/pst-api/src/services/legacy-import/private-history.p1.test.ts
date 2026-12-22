import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb, createExtensionStorageDBService } from "pst-db";
import { historyItemId, historyOwnerKey } from "../core-records/history/identity";
import { createPersonalHistoryStore } from "../personal-history/store";
import { privateFile } from "../records/space-file";
import { prepareSqliteRelayCutover, stageSqliteRecords } from "./preferences";
import { openPreferenceStage } from "./relay-verification";

const principal = (name: string) => ({ managerOrigin: `https://manager.example/${name}`, accountId: "account" });
const seed = async (home: string, relation?: "valid" | "other" | "missing" | "remove") => {
  const db = await createDb({ path: join(home, "pstdio.db") });
  try {
    await db.pglite.exec(`INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','example','PS',now(),now());
      INSERT INTO sessions(id,title,project_id,created_at,updated_at) VALUES ('s','Session','p',now(),now());`);
    const service = createExtensionStorageDBService(db.db);
    const deviceId = await service.logs.writerId();
    const device = { id: deviceId, name: "mine", ownerId: "account" };
    const {
      rows: [session],
    } = await db.pglite.query<{ row: Record<string, unknown> }>(
      "select row_to_json(s) as row from sessions s where id='s'",
    );
    for (const name of ["one", "two"]) {
      const history = createPersonalHistoryStore({
        ...principal(name),
        projectId: "p",
        documents: service.documents,
        index: service.personalHistoryIndex,
        logs: service.logs,
      });
      const target = {
        type: "session",
        id: "t",
        projectId: "p",
        extensionId: "pstdio",
        role: "result",
        label: "Target",
        ...(relation === "other" && { device: { ...device, ownerId: "other" } }),
      };
      const incoming = { type: "session", id: "s", extensionId: "pstdio", projectId: "p" };
      await history.writeRecords("sessions", device, [
        ...(relation
          ? [{ ...session!.row, id: "t", title: "target", anchors_json: relation === "remove" ? [] : [incoming] }]
          : []),
        {
          ...session!.row,
          id: "s",
          title: name,
          anchors_json: relation && relation !== "missing" && relation !== "remove" ? [target] : [],
        },
      ]);
      await history.writeRecords("queues", device, [
        { id: "s", requests: [{ queuePosition: 1, revision: "1", prompt: name, model: null }] },
      ]);
    }
    await db.pglite.exec(`
      INSERT INTO history_sources(owner_id,source_id,kind,device_id,record_id,value,entry_id,sequence,entry_index)
        SELECT owner_id,device_id,kind,device_id,record_id,jsonb_set(value,'{title}','"published"'), 'first',1,0 FROM history_rows WHERE kind='sessions';
      INSERT INTO history_rows(owner_id,device_id,kind,record_id,value)
        SELECT owner_id,device_id,kind,'prior',jsonb_set(jsonb_set(value,'{id}','"prior"'),'{anchors_json}','[{"type":"project","id":"p","extensionId":"pstdio","projectId":"p","role":"primary"},{"type":"project","id":"p","role":"context","label":"Original","metadata":{"section":"intro"}},{"type":"extension-upgrade-review","id":"review","extensionId":"pstdio","projectId":"p","role":"source"}]') FROM history_sources WHERE record_id='s';
      INSERT INTO history_sources(owner_id,source_id,kind,device_id,record_id,value,entry_id,sequence,entry_index)
        SELECT owner_id,device_id,kind,device_id,record_id,value,'earlier',2,0 FROM history_rows WHERE record_id='prior';
      INSERT INTO preferences(scope,scope_id,extension_id,key,sync,value,project_id,updated_at)
        VALUES ('project','p','example.notes','personal','personal','"only one"','p',now());`);
    if (relation === "remove")
      await db.pglite.exec(`UPDATE history_sources SET value=jsonb_set(value,'{anchors_json}', CASE WHEN record_id='s' THEN
      '[{"type":"session","id":"t","projectId":"p","extensionId":"pstdio","role":"result"}]'::jsonb
      ELSE '[{"type":"session","id":"s","projectId":"p","extensionId":"pstdio"}]'::jsonb END)
      WHERE kind='sessions' AND record_id IN ('s','t')`);
    const ext = await service.open({ owner: { workbenchId: "p", extensionId: "example.notes" } });
    await ext.records.commit({ operationId: "shared", edits: [{ recordId: "public", replace: { title: "project" } }] });
    await service.flushStatistics();
    return { home, deviceId, privateOwner: principal("one"), projects: [], release: "0.53.0", startedAt: 91 };
  } finally {
    await db.close();
  }
};
test("pending private session and queue records never cross manager paths or enter the project stream", async () => {
  const home = await mkdtemp(join(tmpdir(), "ps-history-private-"));
  try {
    const input = await seed(home);
    await expect(stageSqliteRecords({ ...input, deviceId: "other" })).rejects.toThrow(
      "Private history device mismatch",
    );
    await stageSqliteRecords(input);
    expect((await stageSqliteRecords(input)).privateHistory).toEqual({ items: 6, pending: 4 });
    await expect(prepareSqliteRelayCutover(input)).rejects.toThrow("Incomplete legacy relay conversion");
    for (const name of ["one", "two"]) {
      const userId = historyOwnerKey(principal(name));
      const store = openPreferenceStage(join(home, "upgrade/staged"), "p", privateFile(userId));
      try {
        expect(store.storedCount()).toBe(name === "one" ? 4 : 3);
        expect(store.count("core/preference")).toBe(name === "one" ? 1 : 0);
        const prior = store.get(`core:${historyItemId("session", input.deviceId, "prior")}`);
        expect(prior).toMatchObject({ canon: null, val: { userId, row: { title: "published" } } });
        expect(prior?.val.links).toMatchObject({
          "primary:core:project": {
            fromItem: true,
            target: { type: "project", id: "p", extensionId: "pstdio", projectId: "p" },
          },
          "context:core:project": {
            fromItem: true,
            implicitOwner: true,
            implicitProject: true,
            target: {
              type: "project",
              id: "p",
              projectId: "p",
              extensionId: "pstdio",
              label: "Original",
              metadata: { section: "intro" },
            },
          },
          "source:extension-upgrade-review:review": {
            fromItem: true,
            target: { type: "extension-upgrade-review", id: "review" },
          },
        });
        const id = (kind: string) => `core:${historyItemId(kind, input.deviceId, "s")}`;
        expect(store.get(id("session"))).toMatchObject({
          kind: "core/history-session",
          canon: { row: { title: "published" } },
          val: { userId, row: { title: name } },
        });
        expect(store.get(id("queue"))?.val.requests).toMatchObject([{ prompt: name }]);
        expect(store.pending().map((entry) => entry.save.changes[0]?.id)).toEqual([id("session"), id("queue")]);
      } finally {
        store.close();
      }
    }
    const team = openPreferenceStage(join(home, "upgrade/staged"), "p", "project.db");
    try {
      expect(team.storedCount()).toBe(1);
      expect(team.get("example.notes:public")?.val.title).toBe("project");
      expect(team.pending()).toEqual([]);
    } finally {
      team.close();
    }
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 60000);

test("an unpublished private edit must match its original log entry", async () => {
  const home = await mkdtemp(join(tmpdir(), "ps-history-damaged-"));
  try {
    const input = await seed(home);
    const db = await createDb({ path: join(home, "pstdio.db") });
    try {
      await db.pglite.exec(`UPDATE log_entries SET fingerprint='wrong'`);
    } finally {
      await db.close();
    }
    await expect(stageSqliteRecords(input)).rejects.toThrow("Pending private history entry mismatch");
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 60000);

test.each([
  "valid",
  "remove",
  "other",
  "missing",
] as const)("private reference proof and pending edits with %s", async (relation) => {
  const home = await mkdtemp(join(tmpdir(), "ps-history-links-"));
  try {
    const input = await seed(home, relation);
    if (relation === "other" || relation === "missing") {
      await expect(stageSqliteRecords(input)).rejects.toThrow("Unresolved private history reference");
      return;
    }
    await stageSqliteRecords(input);
    await stageSqliteRecords(input);
    for (const name of ["one", "two"]) {
      const store = openPreferenceStage(
        join(home, "upgrade/staged"),
        "p",
        privateFile(historyOwnerKey(principal(name))),
      );
      try {
        const id = (entity: string) => `core:${historyItemId("session", input.deviceId, entity)}`;
        expect(store.referencePage({ id: id("s"), dir: "out", limit: 10 }).rows).toMatchObject(
          relation === "remove" ? [] : [{ role: "result", dst: id("t") }],
        );
        expect(store.referencePage({ id: id("t"), dir: "out", limit: 10 }).rows).toHaveLength(0);
        expect(store.referencePage({ id: id("t"), dir: "in", limit: 10 }).rows).toHaveLength(
          relation === "remove" ? 0 : 1,
        );
        if (relation === "remove") expect(store.get(id("s"))?.canon?.links).toBeDefined();
      } finally {
        store.close();
      }
    }
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 60000);
