import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb, createExtensionStorageDBService } from "pst-db";
import { createSyncSpace } from "pst-sync/encryption";
import { historyOwnerKey } from "../core-records/history/identity";
import { createPersonalHistoryStore } from "../personal-history/store";
import { privateFile } from "../records/space-file";
import { prepareSqliteRelayCutover } from "./preferences";
import { openPreferenceStage } from "./relay-verification";

const project = {
  relayOrigin: "https://relay.example",
  managerOrigin: "https://manager.example/one",
  accountId: "account",
  workbenchId: "p",
};
const keys = [{ generation: 1, secret: Buffer.alloc(32, 7).toString("base64url") }];
const fixture = async (home: string, corrupt: string) => {
  const db = await createDb({ path: join(home, "pstdio.db") });
  try {
    await db.pglite.exec(`INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','example','PS',now(),now());
      INSERT INTO owners(project_id,extension_id,joined,"after") VALUES('p','example.notes',true,1);`);
    const service = createExtensionStorageDBService(db.db);
    const deviceId = await service.logs.writerId();
    const history = createPersonalHistoryStore({
      ...project,
      projectId: "p",
      documents: service.documents,
      index: service.personalHistoryIndex,
      logs: service.logs,
    });
    await history.patchRecords("queues", { id: deviceId, name: "mine", ownerId: project.accountId }, [
      { id: "s", requests: [{ queuePosition: 1, revision: "1", prompt: "private", model: null }] },
    ]);
    await service.flushStatistics();
    if (corrupt) await db.pglite.exec(corrupt);
    const space = await createSyncSpace({ projectId: "p", spaceOwner: null, keys });
    const personal = await createSyncSpace({ projectId: "p", spaceOwner: project.accountId, keys });
    return { home, deviceId, projects: [{ ...project, space, personal }], startedAt: 110, release: "0.53.0" };
  } finally {
    await db.close();
  }
};
test.each([
  ["a pending append without a projection", "DELETE FROM history_rows"],
  ["a foreign log", "UPDATE log_streams SET log_name='unknown'"],
  [
    "a cursor without a published source",
    `UPDATE owners SET history_cursor='{"version":2,"sources":{"orphan":9}}' WHERE history_migrated`,
  ],
  ["an index head ahead of its projection", "UPDATE log_streams SET head=9"],
])(
  "relay verification rejects %s",
  async (_, sql) => {
    const home = await mkdtemp(join(tmpdir(), "ps-history-incomplete-"));
    try {
      await expect(prepareSqliteRelayCutover(await fixture(home, sql))).rejects.toThrow(
        "Incomplete legacy relay conversion",
      );
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  },
  60000,
);

test("a private history requires its authenticated relay space even if all edits were made offline", async () => {
  const home = await mkdtemp(join(tmpdir(), "ps-history-writer-"));
  try {
    const input = await fixture(home, "");
    const wrong = await createSyncSpace({ projectId: "p", spaceOwner: "other", keys });
    await expect(
      prepareSqliteRelayCutover({ ...input, projects: input.projects.map((p) => ({ ...p, personal: wrong })) }),
    ).rejects.toThrow("private history");
    const result = await prepareSqliteRelayCutover(input);
    expect(result.privateHistory).toEqual({ items: 1, pending: 1 });
    const staged = join(home, "upgrade/staged");
    const store = openPreferenceStage(staged, "p", privateFile(historyOwnerKey(project)));
    try {
      expect(store.meta().legacy).toMatchObject({
        state: "converted",
        spaceOwner: project.accountId,
        owners: [],
        pending: 1,
      });
      expect(store.pending()).toHaveLength(1);
    } finally {
      store.close();
    }
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 60000);
