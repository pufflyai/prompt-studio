import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb, createExtensionStorageDBService } from "pst-db";
import { createSqliteCoreServices, openSqliteDatabase } from "pst-db/sqlite";
import { createAssetBytesStorage } from "pst-storage";
import type { AssetStore } from "pst-sync";
import { createSyncSpace } from "pst-sync/encryption";
import { createPublicationCatalog } from "../../features/extensions/publication/catalog-store";
import { publishedExtensionsId } from "../../features/extensions/publication/types";
import { createAppRecordsServices } from "../records/service";
import { stageSqliteRecords } from "./preferences";
import { openPreferenceStage } from "./relay-verification";

const owner = { workbenchId: "p", extensionId: publishedExtensionsId };
const payload = Buffer.alloc(1_500_001, 17);
const asset = {
  sha256: createHash("sha256").update(payload).digest("hex"),
  byteLength: payload.length,
  mediaType: "application/octet-stream",
};
const publication = { extensionId: "example.notes", revision: asset.sha256, enabled: false, version: "2.3.4" };
const seed = async (home: string, joined: boolean) => {
  const db = await createDb({ path: join(home, "pstdio.db") });
  try {
    await db.pglite.exec(
      "INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','example','PS',now(),now())",
    );
    const bytes = createAssetBytesStorage(join(home, "storage"));
    await bytes.append(owner, "install", 0, new Blob([payload]).stream());
    await bytes.publish(owner, "install", asset);
    const assets: AssetStore = {
      async verifyComplete(refs) {
        for (const ref of refs) await bytes.verify(owner, ref);
      },
      read: (ref) => bytes.open(owner, ref),
      async receive() {
        throw new Error("unexpected download");
      },
    };
    if (joined)
      await db.pglite.query('INSERT INTO owners(project_id,extension_id,joined,"after") VALUES ($1,$2,true,2)', [
        "p",
        publishedExtensionsId,
      ]);
    const storage = createExtensionStorageDBService(db.db);
    const { records } = await storage.open({ owner, assets });
    const catalog = createPublicationCatalog({ records, verifyComplete: assets.verifyComplete });
    await catalog.select(publication, asset);
    await db.pglite.query(
      "INSERT INTO asset_transfers(owner_id,operation_id,expected,created_at) SELECT id,'install',$1,now() FROM owners WHERE extension_id=$2",
      [JSON.stringify(asset), publishedExtensionsId],
    );

    await storage.flushStatistics();
    const space = await createSyncSpace({
      projectId: "p",
      spaceOwner: null,
      keys: [{ generation: 1, secret: Buffer.alloc(32, 3).toString("base64url") }],
    });
    return {
      home,
      deviceId: "device",
      release: "0.53.0",
      startedAt: 111,
      projects: joined
        ? [
            {
              workbenchId: "p",
              space,
              accountId: "account",
              managerOrigin: "https://manager.example",
              relayOrigin: "https://relay.example",
            },
          ]
        : [],
    };
  } finally {
    await db.close();
  }
};

test.each([
  true,
  false,
])("the core catalog reopens a staged package, choice and local bytes, joined=%p", async (joined) => {
  const home = await mkdtemp(join(tmpdir(), "ps-published-"));
  try {
    const options = await seed(home, joined);
    await stageSqliteRecords(options);
    expect((await stageSqliteRecords(options)).records).toMatchObject({ live: 2, pending: joined ? 1 : 0 });
    const staged = join(home, "upgrade/staged");
    const store = openPreferenceStage(staged, "p", "project.db");
    try {
      expect(store.count("core/published-extension")).toBe(2);
      if (joined)
        expect(store.pending()[0]?.save.changes.map((c) => c.id)).toEqual([
          `core:published:package:${asset.sha256}`,
          "core:published:selection:example.notes",
        ]);
    } finally {
      store.close();
    }
    const storageRoot = join(home, "storage");
    const connection = openSqliteDatabase({ home: staged, experimental: true });
    const manager = createAppRecordsServices({
      home: staged,
      storageRoot,
      local: createSqliteCoreServices(connection.db),
      deviceId: "device",
    });
    try {
      const catalog = manager.core.publishedExtensions({
        projectId: "p",
        authorizeWrite: async () => {},
        readPolicy: async () => [],
      });
      expect(await catalog.read("example.notes")).toMatchObject({ publication, asset, damaged: false });
      await createAssetBytesStorage(storageRoot).verify(owner, asset);
      const reader = manager.records.forAssetTransfers({ projectId: "p", ownerId: "core" });
      expect(await reader.get("install")).toMatchObject({ status: "complete", asset });
      expect(await new Response(await reader.read(asset)).bytes()).toEqual(new Uint8Array(payload));
    } finally {
      await manager.records.close();
      connection.close();
    }
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 60000);

test("a legacy selector cannot activate another extension's package", async () => {
  const home = await mkdtemp(join(tmpdir(), "ps-published-wrong-"));
  try {
    const options = await seed(home, false);
    const db = await createDb({ path: join(home, "pstdio.db") });
    try {
      await db.pglite.exec(
        "UPDATE records SET value=jsonb_set(value,'{extensionId}','\"example.other\"') WHERE record_id LIKE 'package:%'",
      );
    } finally {
      await db.close();
    }
    await expect(stageSqliteRecords(options)).rejects.toThrow("Unresolved legacy package selection");
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 60000);
