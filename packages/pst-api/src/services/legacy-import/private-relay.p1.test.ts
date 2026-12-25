import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { extensionTransportName } from "pst-api-contracts/extension-host";
import { createDb, createExtensionStorageDBService } from "pst-db";
import { createSyncSpace } from "pst-sync/encryption";
import { historyOwnerKey } from "../core-records/history/identity";
import { seenPrincipal } from "../core-records/seen";
import { createPersonalHistoryStore } from "../personal-history/store";
import { privateFile } from "../records/space-file";
import { createLegacyBridge } from "../relay/legacy-bridge";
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

test.each([[1], [2]])("private seen acknowledgments use the exact legacy stream receipt at %s", async (receipt) => {
  const home = await mkdtemp(join(tmpdir(), "ps-history-seen-"));
  try {
    const input = await fixture(home, "");
    const extensionId = seenPrincipal(project);
    const id = "a".repeat(64);
    const db = await createDb({ path: join(home, "pstdio.db") });
    try {
      await db.pglite.query('INSERT INTO owners(project_id,extension_id,joined,"after") VALUES ($1,$2,true,2)', [
        "p",
        extensionId,
      ]);
      const storage = createExtensionStorageDBService(db.db);
      const { records } = await storage.open({ owner: { workbenchId: "p", extensionId } });
      await records.commit({ operationId: "ack", edits: [{ recordId: id, set: { "/device": "12" } }] });
      await storage.flushStatistics();
    } finally {
      await db.close();
    }
    const documentId = await input.projects[0]!.personal.documentId(
      extensionTransportName(extensionId, "record-stream-v2"),
    );
    const bridge = createLegacyBridge(project, join(home, "state")).document(project.accountId, documentId);
    await bridge.freeze();
    await bridge.complete(receipt);
    if (receipt !== 2) {
      await expect(prepareSqliteRelayCutover(input)).rejects.toThrow("receipt and cursor disagree");
      return;
    }
    const result = await prepareSqliteRelayCutover(input);
    expect(result.privateHistory).toEqual({ items: 2, pending: 2 });
    const store = openPreferenceStage(join(home, "upgrade/staged"), "p", privateFile(historyOwnerKey(project)));
    try {
      expect(store.meta().legacy).toMatchObject({
        state: "converted",
        owners: [{ documentId, after: 2, receipt: 2, skipped: false }],
      });
      expect(store.get(`core:seen:${id}`)?.val.revisions).toEqual({ device: "12" });
    } finally {
      store.close();
    }
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 60000);
