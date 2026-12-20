import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { legacyExtensionApi, recordsExtensionApi } from "pst-api-contracts/extension-host";
import { createAssetTransfersDBService, createDb, createExtensionStorageDBService } from "pst-db";
import { createSqliteCoreServices, openSqliteDatabase } from "pst-db/sqlite";
import { createAssetBytesStorage } from "pst-storage";
import { createAssetTransferService } from "../asset-transfer-service";
import { createProjectWork } from "../project-work";
import { createRecordAssetTransferService } from "../record-storage/asset-service";
import { createRecordProjectionStore } from "../record-storage/projections";
import { createAppRecordsServices } from "../records/service";
import { createSharedArtifactMount } from "../shared-files/artifact-mount";
import { stageSqliteRecords } from "./preferences";

const seed = async (home: string, orphan = false) => {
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
    const mount = createSharedArtifactMount(
      {
        extensionApiMode: legacyExtensionApi,
        extensionStorageService: createExtensionStorageDBService(db.db),
        assetTransferService: createAssetTransferService({
          transfers: createAssetTransfersDBService(db.db),
          bytes: createAssetBytesStorage(join(home, "storage")),
        }),
      },
      input,
    );
    await mount.writeText("folder/one", "before");
    expect(await mount.exists("missing")).toBe(false);
    await mount.writeText("folder/two", "shared");
    await mount.writeText("gone", "remove me");
    await mount.delete("gone");
    const file = join(mount.root, "folder/one");
    await writeFile(file, "unstaged");
    return { input, file };
  } finally {
    await db.close();
  }
};

test("a legacy artifact tree and its disk baseline survive verification and the first SQLite reconciliation", async () => {
  const home = await mkdtemp(join(tmpdir(), "ps-artifact-import-"));
  try {
    const { input, file } = await seed(home);
    const upgrade = { home, deviceId: "device", projects: [], release: "0.53.0", startedAt: 110 };
    await stageSqliteRecords(upgrade);
    await stageSqliteRecords(upgrade);
    expect(await readFile(file, "utf8")).toBe("unstaged");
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
      expect(await cold.readText("folder/two")).toBe("shared");
      const mount = createSharedArtifactMount(deps, input);
      expect(await mount.readText("folder/one")).toBe("unstaged");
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
