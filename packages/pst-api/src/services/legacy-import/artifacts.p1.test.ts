import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { legacyExtensionApi, recordsExtensionApi } from "pst-api-contracts/extension-host";
import { createAssetTransfersDBService, createDb, createExtensionStorageDBService } from "pst-db";
import { createSqliteCoreServices, openSqliteDatabase } from "pst-db/sqlite";
import { resolveArtifactMountRoot } from "pst-extensions";
import { createAssetBytesStorage } from "pst-storage";
import { createRecordAssets } from "../../features/extensions/command-environment/record-assets";
import { createAssetTransferService } from "../asset-transfer-service";
import { createProjectWork } from "../project-work";
import { createRecordAssetTransferService } from "../record-storage/asset-service";
import { createRecordProjectionStore } from "../record-storage/projections";
import { createAppRecordsServices } from "../records/service";
import { bindArtifactDocument } from "../records-native/artifact-source";
import { createSharedArtifactMount } from "../shared-files/artifact-mount";
import { fileRecordId } from "../shared-files/file-tree";
import { stageSqliteRecords } from "./preferences";

const documentKey = "1".repeat(64);
const seed = async (home: string, orphan = false, bound: false | "editor" | "disk" = false) => {
  const db = await createDb({ path: join(home, "pstdio.db") });
  const input = {
    projectId: "p",
    extensionId: "example.notes",
    repoRoot: join(home, "work"),
    name: "notes",
    mountPath: "files",
  };
  try {
    await db.pglite.exec(
      "INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','example','PS',now(),now())",
    );
    if (!orphan)
      await db.pglite.query(
        "INSERT INTO workspaces(id,name,project_id,workspace_shorthand,created_at,updated_at,root_path) VALUES ('w','Work','p','WS-1',now(),now(),$1)",
        [input.repoRoot],
      );
    const deps = {
      extensionApiMode: legacyExtensionApi,
      extensionStorageService: createExtensionStorageDBService(db.db),
      assetTransferService: createAssetTransferService({
        transfers: createAssetTransfersDBService(db.db),
        bytes: createAssetBytesStorage(join(home, "storage")),
      }),
    };
    const mount = createSharedArtifactMount(deps, input);
    await mount.writeText("folder/one", "before");
    expect(await mount.exists("missing")).toBe(false);
    await mount.writeText("folder/two", "shared");
    await mount.writeText("gone", "remove me");
    await mount.delete("gone");
    if (bound) {
      const owner = { workbenchId: input.projectId, extensionId: input.extensionId };
      const storage = await deps.extensionStorageService.open({
        owner,
        assets: createRecordAssets(deps.assetTransferService, owner),
      });
      await storage.records.bindText({ recordId: fileRecordId("files/folder/two"), documentKey, content: "shared" });
      const text = deps.extensionStorageService.openNativeTextDocument({ owner, fileId: documentKey });
      await text.save("edited before upgrade");
      expect(await mount.readText("folder/two")).toBe("edited before upgrade");
      if (bound === "editor") await text.save("latest unprojected edit");
      else await writeFile(join(mount.root, "folder/two"), "outside edit");
    }
    const file = join(mount.root, "folder/one");
    await writeFile(file, "unstaged");
    return { input, file };
  } finally {
    await db.close();
  }
};

for (const bound of [false, "editor", "disk"] as const)
  test(`a legacy artifact tree and its disk baseline survive the first SQLite reconciliation, bound=${bound}`, async () => {
    const home = await mkdtemp(join(tmpdir(), "ps-artifact-import-"));
    try {
      const { input, file } = await seed(home, false, bound);
      const upgrade = { home, deviceId: "device", projects: [], release: "0.53.0", startedAt: 110 };
      await stageSqliteRecords(upgrade);
      await stageSqliteRecords(upgrade);
      expect(await readFile(file, "utf8")).toBe("unstaged");
      if (bound === "editor")
        expect(await readFile(join(resolveArtifactMountRoot(input), "folder/two"), "utf8")).toBe(
          "edited before upgrade",
        );
      const staged = join(home, "upgrade/staged");
      const connection = openSqliteDatabase({ home: staged, experimental: true });
      const local = createSqliteCoreServices(connection.db);
      const storageRoot = join(home, "storage");
      const { records } = createAppRecordsServices({ home: staged, storageRoot, local, deviceId: "device" });
      const projectWork = createProjectWork();
      const recordProjections = createRecordProjectionStore({ metadata: local.projections, storageRoot, projectWork });
      try {
        const deps = {
          extensionApiMode: recordsExtensionApi,
          recordsService: records,
          recordProjections,
          assetTransferService: createRecordAssetTransferService({ records, storageRoot, projectWork }),
        };
        const cold = createSharedArtifactMount(deps, { ...input, repoRoot: join(home, "other") });
        expect(await cold.readText("folder/one")).toBe("before");
        const expected = bound === "editor" ? "latest unprojected edit" : "shared";
        const shared = bound === "disk" ? "edited before upgrade" : expected;
        const final = bound === "disk" ? "outside edit" : expected;
        expect(await cold.readText("folder/two")).toBe(shared);
        if (bound) {
          const files = records.forOwner({ projectId: "p", ownerId: input.extensionId });
          const id = await bindArtifactDocument(files, fileRecordId("files/folder/two"), documentKey, shared);
          expect(id).toBe(`document:${documentKey}`);
        }
        const mount = createSharedArtifactMount(deps, input);
        expect(await mount.readText("folder/one")).toBe("unstaged");
        expect(await mount.readText("folder/two")).toBe(final);
        expect(await cold.readText("folder/two")).toBe(final);
        expect(await readFile(join(mount.root, "folder/two"), "utf8")).toBe(final);
        expect(await cold.readText("folder/one")).toBe("unstaged");
        expect(await mount.exists("gone")).toBe(false);
        await mount.writeText("missing", "now exists");
        expect(await cold.readText("missing")).toBe("now exists");
        await mount.writeText("gone", "new file");
        expect(await cold.readText("gone")).toBe("new file");
      } finally {
        await recordProjections.close();
        await records.close();
        connection.close();
      }
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });
test("a legacy artifact baseline with no known workspace blocks staging without touching disk", async () => {
  const home = await mkdtemp(join(tmpdir(), "ps-artifact-orphan-"));
  try {
    const { file } = await seed(home, true);
    await expect(
      stageSqliteRecords({ home, deviceId: "device", projects: [], release: "0.53.0", startedAt: 110 }),
    ).rejects.toThrow("workspace");
    expect(await readFile(file, "utf8")).toBe("unstaged");
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test("a missing legacy editor cannot fall back to the original immutable asset", async () => {
  const home = await mkdtemp(join(tmpdir(), "ps-missing-note-"));
  try {
    const { input } = await seed(home, false, "editor");
    const db = await createDb({ path: join(home, "pstdio.db") });
    try {
      const result = await db.pglite.query("DELETE FROM documents WHERE key=$1 RETURNING id", [
        JSON.stringify(["native-markdown", documentKey]),
      ]);
      expect(result.rows).toHaveLength(1);
    } finally {
      await db.close();
    }
    await expect(
      stageSqliteRecords({ home, deviceId: "device", projects: [], release: "0.53.0", startedAt: 110 }),
    ).rejects.toThrow("Missing legacy artifact editor history");
    const original = join(resolveArtifactMountRoot(input), "folder/two");
    expect(await readFile(original, "utf8")).toBe("edited before upgrade");
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});
