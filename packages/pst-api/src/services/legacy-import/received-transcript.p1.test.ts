import { expect, test } from "bun:test";
import { mkdtemp, rename, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb, createExtensionStorageDBService } from "pst-db";
import { createAssetBytesStorage } from "pst-storage";
import { createSyncSpace } from "pst-sync/encryption";
import { historyItemId, historyOwnerKey } from "../core-records/history/identity";
import { transcriptSchema } from "../core-records/history/transcript";
import { personalIndexLogName } from "../personal-history/index-projection-sync";
import { messageEntries } from "../personal-history/log-entries";
import { createSessionLogFiles, historyNamespace } from "../personal-history/log-files";
import { sessionLogName } from "../personal-history/log-publisher";
import { genericSessionLogName } from "../personal-history/log-stream";
import { createPersonalHistoryStore } from "../personal-history/store";
import { recordAssetByteOwner } from "../record-storage/asset-identity";
import { privateFile } from "../records/space-file";
import { prepareSqliteRelayCutover, stageSqliteRecords } from "./preferences";
import { openPreferenceStage } from "./relay-verification";

const principal = { managerOrigin: "https://manager.example/one", accountId: "account", projectId: "p" };
const userId = historyOwnerKey(principal);
const message = (id: string, text: string) => ({
  id,
  role: "assistant" as const,
  parts: [{ type: "text" as const, text }],
});
const latest = message("a", "🦊東京".repeat(165000));
const second = message("b", "next");
const seed = async (home: string, head: number, legacy = false) => {
  const storageRoot = join(home, "storage");
  const db = await createDb({ path: join(home, "pstdio.db") });
  try {
    await db.pglite.exec(`INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','example','PS',now(),now());
 INSERT INTO sessions(id,title,project_id,created_at,updated_at) VALUES ('s','Local session','p',now(),now())`);
    const service = createExtensionStorageDBService(db.db);
    const deviceId = await service.logs.writerId();
    const files = createSessionLogFiles(storageRoot);
    const history = createPersonalHistoryStore({
      ...principal,
      documents: service.documents,
      index: service.personalHistoryIndex,
      logs: service.logs,
      files,
    });
    await history.readRecords("sessions");
    const namespace = historyNamespace(principal);
    if (legacy) {
      await files.savePage(namespace, "s", 1, [
        ...messageEntries(0, message("a", "first")),
        ...messageEntries(1, second),
      ]);
      await files.savePage(namespace, "s", 2, messageEntries(0, latest));
    } else {
      const stream = await service.logs.stream(
        history.owner,
        { name: "session", scope: "s", stream: "peer", writer: "device" },
        files.payloads(namespace, "s"),
      );
      const entry = (id: string, lines: string[]) => ({
        id,
        writerId: "peer",
        createdAt: new Date().toISOString(),
        value: { lines },
      });
      await stream.receive(
        [
          {
            sequence: 1,
            entries: [entry("initial", [...messageEntries(0, message("a", "first")), ...messageEntries(1, second)])],
          },
          { sequence: 2, entries: [entry("edit", messageEntries(0, latest))] },
        ],
        2,
      );
    }
    const { rows } = await db.pglite.query<{ row: Record<string, unknown> }>(
      "select row_to_json(s) as row from sessions s where id='s'",
    );
    const session = {
      ...rows[0]!.row,
      title: "Remote",
      device: { id: "peer", name: "Laptop", ownerId: "account" },
      session_file_id: "remote-only",
    };
    for (const [kind, value] of [
      ["sessions", session],
      ["heads", { id: "s", sequence: head, format: legacy ? undefined : "append-log-v1" }],
      ["publications", { id: "s", head, version: "complete", format: legacy ? undefined : "append-log-v1" }],
    ] as const) {
      await db.pglite.query(
        `INSERT INTO history_rows(owner_id,device_id,kind,record_id,value) SELECT id,'peer',$1,'s',$2::jsonb FROM owners WHERE extension_id=$3`,
        [kind, JSON.stringify(value), history.owner.extensionId],
      );
    }
    await db.pglite.exec(`INSERT INTO history_sources(owner_id,source_id,kind,device_id,record_id,value,entry_id,sequence,entry_index)
 SELECT owner_id,device_id,kind,device_id,record_id,value,kind,1,0 FROM history_rows`);
    await service.flushStatistics();
    const pointer = await db.pglite.query<{ id: string }>(
      "select convert_from(entry,'UTF8') as id from log_entries where entry_id='edit'",
    );
    return {
      payload: legacy
        ? join(storageRoot, "personal-history", namespace, "s.pages", "0000000000000001.json")
        : join(storageRoot, "personal-history", namespace, "s.payloads", `${pointer.rows[0]!.id}.json`),
      input: { home, deviceId, projects: [], release: "0.53.0", startedAt: 95 },
    };
  } finally {
    await db.close();
  }
};

test("remote log entries restore corrected messages in private asset chunks and reverify on restart", async () => {
  const home = await mkdtemp(join(tmpdir(), "ps-history-remote-"));
  try {
    const { input, payload } = await seed(home, 2);
    await stageSqliteRecords(input);
    expect((await stageSqliteRecords(input)).privateHistory).toEqual({ items: 1, pending: 0 });
    const store = openPreferenceStage(join(home, "upgrade/staged"), "p", privateFile(userId));
    try {
      const item = store.get(`core:${historyItemId("session", "peer", "s")}`);
      const transcript = transcriptSchema.parse(item?.val.transcript);
      expect(transcript.chunks).toHaveLength(2);
      const assets = createAssetBytesStorage(join(home, "storage"));
      const owner = recordAssetByteOwner({ projectId: "p", ownerId: "core", space: { type: "private", userId } });
      const result = [];
      for (const { $asset } of transcript.chunks) {
        result.push(Buffer.from(await new Response(await assets.open(owner, $asset)).arrayBuffer()));
        await expect(assets.open({ ...owner, extensionId: "core" }, $asset)).rejects.toThrow();
      }
      expect(JSON.parse(Buffer.concat(result).toString())).toEqual([latest, second]);
    } finally {
      store.close();
    }
    await writeFile(payload, "{}");
    await expect(stageSqliteRecords(input)).rejects.toThrow("Personal log payload changed");
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 60000);
test("published session heads cannot outrun the received log", async () => {
  const home = await mkdtemp(join(tmpdir(), "ps-history-ahead-"));
  try {
    const { input } = await seed(home, 3);
    await expect(stageSqliteRecords(input)).rejects.toThrow("Incomplete received session log");
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 60000);

test("pre-append pages retain late edits and cannot be substituted with external files", async () => {
  const home = await mkdtemp(join(tmpdir(), "ps-history-pages-"));
  try {
    const { input, payload } = await seed(home, 2, true);
    await stageSqliteRecords(input);
    expect((await stageSqliteRecords(input)).privateHistory).toEqual({ items: 1, pending: 0 });
    const store = openPreferenceStage(join(home, "upgrade/staged"), "p", privateFile(userId));
    try {
      const transcript = transcriptSchema.parse(
        store.get(`core:${historyItemId("session", "peer", "s")}`)?.val.transcript,
      );
      expect(transcript.byteLength).toBe(Buffer.byteLength(JSON.stringify([latest, second])));
      expect(transcript.chunks).toHaveLength(2);
    } finally {
      store.close();
    }
    const external = join(home, "moved");
    await rename(payload, external);
    await expect(stageSqliteRecords(input)).rejects.toThrow("Incomplete legacy transcript pages");
    await symlink(external, payload);
    await expect(stageSqliteRecords(input)).rejects.toThrow("Invalid legacy transcript page");
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 60000);

test.each([
  [true],
  [false],
])("verified private cutover includes the received transcript and index heads, legacy=%s", async (legacy) => {
  const home = await mkdtemp(join(tmpdir(), "ps-history-heads-"));
  try {
    const { input } = await seed(home, 2, legacy);
    const db = await createDb({ path: join(home, "pstdio.db") });
    try {
      await db.pglite.exec(`INSERT INTO owners(project_id,extension_id,joined,"after") VALUES('p','example.notes',true,1);
        UPDATE owners SET history_cursor='{"version":2,"sources":{"peer":1}}' WHERE history_migrated;`);
    } finally {
      await db.close();
    }
    const keys = [{ generation: 1, secret: Buffer.alloc(32, 7).toString("base64url") }];
    const space = await createSyncSpace({ projectId: "p", spaceOwner: null, keys });
    const personal = await createSyncSpace({ projectId: "p", spaceOwner: principal.accountId, keys });
    const project = { ...principal, workbenchId: "p", relayOrigin: "https://relay.example", space, personal };
    const options = { ...input, projects: [project] };
    await prepareSqliteRelayCutover(options);
    expect((await prepareSqliteRelayCutover(options)).privateHistory.items).toBe(1);
    const store = openPreferenceStage(join(home, "upgrade/staged"), "p", privateFile(userId));
    try {
      const session = legacy ? sessionLogName("s") : genericSessionLogName("s", "peer");
      expect(store.meta().legacy).toMatchObject({
        state: "converted",
        spaceOwner: principal.accountId,
        owners: [
          { documentId: await personal.documentId(personalIndexLogName("peer")), after: 1, skipped: false },
          { documentId: await personal.documentId(session), after: 2, skipped: false },
        ],
      });
      expect(
        transcriptSchema.parse(store.get(`core:${historyItemId("session", "peer", "s")}`)?.val.transcript).byteLength,
      ).toBe(Buffer.byteLength(JSON.stringify([latest, second])));
    } finally {
      store.close();
    }
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 60000);
