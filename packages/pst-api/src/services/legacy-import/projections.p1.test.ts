import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb, createExtensionStorageDBService } from "pst-db";
import { createSqliteCoreServices, openSqliteDatabase } from "pst-db/sqlite";
import { seedTextDocument } from "pst-sync/text";
import * as Y from "yjs";
import { createProjectWork } from "../project-work";
import { projectionDigest } from "../record-storage/projection-checkpoint";
import { createRecordProjectionStore } from "../record-storage/projections";
import { stageSqliteRecords } from "./preferences";

const documentKey = "a".repeat(64);
const seed = async (home: string, divergent = false) => {
  const root = join(home, "project");
  const db = await createDb({ path: join(home, "pstdio.db") });
  const owner = { workbenchId: "p", extensionId: "example.notes" };
  const other = new Y.Doc();
  try {
    await db.pglite.exec(
      "INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','example','PS',now(),now())",
    );
    const storage = createExtensionStorageDBService(db.db);
    const source = storage.openNativeTextDocument({ owner, fileId: documentKey });
    await source.seed("original");
    const baseline = (await source.snapshot()).state;
    const projections = storage.nativeFileProjections;
    const key = (kind: string, path: string) => ({
      owner,
      documentKey,
      projectionKey: JSON.stringify([kind, root, path]),
    });
    await seedTextDocument(other, "original");
    await projections.initialize({
      ...key("workspace-file", "note.md"),
      state: divergent ? Y.encodeStateAsUpdate(other) : baseline,
    });
    await projections.initialize({ ...key("artifact-file", "second.md"), state: baseline });
    await source.save("new text");
    const pending = (await source.snapshot()).state;
    await projections.begin({ ...key("workspace-file", "note.md"), state: pending });
    return {
      input: { home, deviceId: "device", projects: [], release: "0.53.0", startedAt: 110 },
      baseline,
      pending,
      address: {
        owner: { projectId: "p", ownerId: "example.notes" },
        root,
        path: "note.md",
        itemId: `document:${documentKey}`,
        textPath: "/text",
      },
    };
  } finally {
    other.destroy();
    await db.close();
  }
};

test("two physical copies preserve distinct baselines and interrupted writes through upgrade and restart", async () => {
  const home = await mkdtemp(join(tmpdir(), "ps-projection-"));
  try {
    const { input, baseline, pending, address } = await seed(home);
    await stageSqliteRecords(input);
    await stageSqliteRecords(input);
    const connection = openSqliteDatabase({ home: join(home, "upgrade/staged"), experimental: true });
    const metadata = createSqliteCoreServices(connection.db).projections;
    const store = createRecordProjectionStore({
      metadata,
      storageRoot: join(home, "storage"),
      projectWork: createProjectWork(),
    });
    try {
      expect(metadata.page({ projectId: "p", limit: 10 })).toHaveLength(2);
      const current = await store.read(address);
      expect(current?.baseline.state).toEqual(new Uint8Array(baseline));
      expect(current?.pending?.state).toEqual(new Uint8Array(pending));
      expect((await store.read({ ...address, path: "second.md" }))?.pending).toBeNull();
      expect(await store.recover(address, projectionDigest("different"))).toBe("conflict");
      expect(await store.recover(address, projectionDigest("new text"))).toBe("completed");
      expect((await store.read(address))?.baseline.state).toEqual(new Uint8Array(pending));
    } finally {
      await store.close();
      connection.close();
    }
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 60000);
test("equal text from an unrelated editor does not qualify as a projection baseline", async () => {
  const home = await mkdtemp(join(tmpdir(), "ps-projection-other-"));
  try {
    const { input } = await seed(home, true);
    await expect(stageSqliteRecords(input)).rejects.toThrow("Unrelated legacy projection history");
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 60000);

test.each(["metadata", "file", "cursor"])("resuming rejects damaged projection %s", async (damage) => {
  const home = await mkdtemp(join(tmpdir(), "ps-projection-damage-"));
  try {
    const { input } = await seed(home);
    await stageSqliteRecords(input);
    const connection = openSqliteDatabase({ home: join(home, "upgrade/staged"), experimental: true });
    try {
      const metadata = createSqliteCoreServices(connection.db).projections;
      const row = metadata.page({ projectId: "p", limit: 1 })[0]!;
      if (damage === "metadata") metadata.put({ ...row, path: "other.md" });
      if (damage === "file")
        await Bun.write(
          join(
            home,
            "storage",
            "record-projections",
            projectionDigest("p"),
            row.item_id,
            `${row.baseline_sha256}.checkpoint`,
          ),
          "damaged",
        );
      if (damage === "cursor")
        connection.sqlite.run(
          "UPDATE meta SET value=json_set(value,'$.signature',?) WHERE key='upgrade:projections:p'",
          ["a".repeat(64)],
        );
    } finally {
      connection.close();
    }
    await expect(stageSqliteRecords(input)).rejects.toThrow(
      /Projection verification failed|checksum mismatch|Invalid projection checkpoint/,
    );
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 60000);
