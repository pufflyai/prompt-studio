import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createDb, createExtensionStorageDBService, createProjectsDBService } from "pst-db";
import { openSqliteDatabase } from "pst-db/sqlite";
import { createAssetBytesStorage } from "pst-storage";
import { storageRecordId } from "pst-sync/records";
import { EventBus } from "../../features/sync/event-bus";
import { openSqliteAppDomain } from "../../open-sqlite-app-domain";
import { convertSqliteHome, stageSqliteRecords } from "./preferences";

const body = Buffer.alloc(1_500_001, 23);
const asset = {
  sha256: createHash("sha256").update(body).digest("hex"),
  byteLength: body.length,
  mediaType: "application/octet-stream",
};
const owner = { workbenchId: "p", extensionId: "example.notes" };
const stamp = "2026-10-19T13:00:00.000Z";
const seedLegacy = async (home: string, removeProject = false) => {
  const db = await createDb({ path: join(home, "pstdio.db") });
  const storageRoot = join(home, "storage");
  const bytes = createAssetBytesStorage(storageRoot);
  try {
    await db.pglite.exec(
      "INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','example','PS',now(),now())",
    );
    await bytes.append(owner, "install", 0, new Blob([body]).stream());
    await bytes.publish(owner, "install", asset);
    const { records } = await createExtensionStorageDBService(db.db).open({
      owner,
      assets: {
        verifyComplete: async (refs) => {
          for (const asset of refs) await bytes.verify(owner, asset);
        },
        read: (ref) => bytes.open(owner, ref),
        receive: async () => {
          throw new Error("No download expected");
        },
      },
    });
    await records.commit({
      operationId: "upload",
      edits: [
        {
          recordId: storageRecordId(["blob-file"], "file-a"),
          replace: {
            name: "notes.bin",
            mimeType: asset.mediaType,
            scopeType: "project",
            scopeId: "p",
            createdAt: stamp,
            updatedAt: stamp,
          },
          asset,
          deleted: false,
        },
      ],
    });
    if (removeProject) expect(await createProjectsDBService(db.db).remove(owner.workbenchId)).toBe(true);
  } finally {
    await db.close();
  }
  const input = { home, deviceId: "device", projects: [], release: "0.53.0", startedAt: 110 };
  return { input, storageRoot, bytes };
};

const seed = async (home: string) => {
  const { input, storageRoot, bytes } = await seedLegacy(home);
  await stageSqliteRecords(input);
  expect((await stageSqliteRecords(input)).writes).toBe(0);
  const open = () =>
    openSqliteAppDomain({
      home: join(home, "upgrade/staged"),
      storageRoot,
      experimental: true,
      eventBus: new EventBus(),
      workspaceHooks: {},
      identity: () => undefined,
      cleanup: {
        onCleanupError: (error) => {
          throw error;
        },
        onRepaired: () => {},
      },
      beforeFileWrite: async () => {},
    });
  const path = join(
    storageRoot,
    "files",
    Buffer.from("p").toString("base64url"),
    Buffer.from("file-a").toString("base64url"),
  );
  return { open, path, bytes, input };
};

test("a live blob in a soft-deleted project stops conversion before the switch", async () => {
  const home = await mkdtemp(join(tmpdir(), "ps-blob-inactive-"));
  try {
    const { input, bytes } = await seedLegacy(home, true);
    await expect(convertSqliteHome(input)).rejects.toThrow("inactive project");
    expect(existsSync(join(home, "pstdio.db.lock/sqlite-upgrade.json"))).toBe(false);
    expect(existsSync(join(home, ".pstdio-engine.json"))).toBe(false);
    const original = await createDb({ path: join(home, "pstdio.db") });
    try {
      expect(await createProjectsDBService(original.db).get(owner.workbenchId)).toBeNull();
      await bytes.verify(owner, asset);
    } finally {
      await original.close();
    }
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test("a promoted legacy blob becomes a local file once, with its stable ID and original scope", async () => {
  const home = await mkdtemp(join(tmpdir(), "ps-blob-"));
  try {
    const { open, path, bytes } = await seed(home);
    expect(existsSync(path)).toBe(false);
    const first = await open();
    try {
      const file = first.state.local.files.get("file-a");
      expect(file).toMatchObject({
        project_id: "p",
        owner: "example.notes",
        scope: JSON.stringify(["project", "p"]),
        file_kind: "extension",
        file_name: "notes.bin",
        storage_path: path,
        created_at: stamp,
        updated_at: stamp,
        hash: asset.sha256,
        size_bytes: body.length,
      });
      expect(await Bun.file(path).bytes()).toEqual(new Uint8Array(body));
      await first.domain.fileService.remove("file-a");
    } finally {
      await first.close();
    }
    const next = await open();
    try {
      expect(next.state.local.files.get("file-a")).toBeNull();
      expect(existsSync(path)).toBe(false);
      await bytes.verify(owner, asset);
    } finally {
      await next.close();
    }
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});
test("interrupted extension file materialization never replaces an unrelated file", async () => {
  const home = await mkdtemp(join(tmpdir(), "ps-blob-collision-"));
  try {
    const { open, path } = await seed(home);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, "another file");
    let host: Awaited<ReturnType<typeof open>> | undefined;
    try {
      await expect(
        open().then((value) => {
          host = value;
        }),
      ).rejects.toThrow("extension file");
      expect(await Bun.file(path).text()).toBe("another file");
    } finally {
      await host?.close();
    }
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test("a missing file receipt stops first open before exposing a partial registry", async () => {
  const home = await mkdtemp(join(tmpdir(), "ps-blob-receipt-"));
  try {
    const { open, path } = await seed(home);
    const target = openSqliteDatabase({ home: join(home, "upgrade/staged"), experimental: true });
    try {
      target.sqlite.run("DELETE FROM meta WHERE key GLOB 'upgrade:promoted-file:*'");
    } finally {
      target.close();
    }
    await expect(open().then((host) => host.close())).rejects.toThrow("receipt");
    expect(existsSync(path)).toBe(false);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test("an upload deleted between staging attempts stays deleted on first open", async () => {
  const home = await mkdtemp(join(tmpdir(), "ps-blob-removed-"));
  try {
    const { open, path, input } = await seed(home);
    const db = await createDb({ path: join(home, "backups", "sqlite-upgrade-110", "work", "pstdio.db") });
    try {
      const { records } = await createExtensionStorageDBService(db.db).open({ owner });
      await records.commit({
        operationId: "remove",
        edits: [{ recordId: storageRecordId(["blob-file"], "file-a"), deleted: true }],
      });
    } finally {
      await db.close();
    }
    await stageSqliteRecords(input);
    expect((await stageSqliteRecords(input)).writes).toBe(0);
    const next = await open();
    try {
      expect(next.state.local.files.get("file-a")).toBeNull();
      expect(existsSync(path)).toBe(false);
    } finally {
      await next.close();
    }
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});
