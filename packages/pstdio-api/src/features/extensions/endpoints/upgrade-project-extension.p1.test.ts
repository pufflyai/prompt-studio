import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { legacyExtensionApi } from "pstdio-api-contracts/extension-host";
import { acceptPreparedRevision, prepareExtensionRevision } from "pstdio-extensions";
import { registrySourceRef } from "pstdio-extensions/distribution";
import { createTestApp } from "../../../test-utils/create-test-app";
import { folderProjectInput } from "../../../test-utils/folder-project-input";
import { createTestHarnessRegistry } from "../../harnesses/test-harness-registry";
import { hashExtensionSource, loadExtensionSource } from "../extension-runtime";
import { ExtensionUpgradeNeedsReviewError } from "../extension-upgrade-baseline";
import { createTestExtensionSource } from "../test-utils/create-test-extension-source";

type AppHandle = Awaited<ReturnType<typeof createTestApp>>;

let handle: AppHandle;
let registry: ReturnType<typeof Bun.serve>;
let originalDefaultExtensions: string | undefined;
let originalPstdioHome: string | undefined;
let tempRoot: string;

beforeAll(async () => {
  originalDefaultExtensions = process.env.PSTDIO_DEFAULT_EXTENSIONS;
  originalPstdioHome = process.env.PSTDIO_HOME;
  tempRoot = mkdtempSync(join(tmpdir(), "pstdio-api-upgrade-extension-test-"));
  process.env.PSTDIO_DEFAULT_EXTENSIONS = "[]";
  process.env.PSTDIO_HOME = join(tempRoot, "pstdio-home");
});

afterAll(async () => {
  await handle?.close();
  await registry?.stop(true);
  if (originalDefaultExtensions === undefined) delete process.env.PSTDIO_DEFAULT_EXTENSIONS;
  else process.env.PSTDIO_DEFAULT_EXTENSIONS = originalDefaultExtensions;
  if (originalPstdioHome === undefined) delete process.env.PSTDIO_HOME;
  else process.env.PSTDIO_HOME = originalPstdioHome;
  rmSync(tempRoot, { recursive: true, force: true });
});

const createProject = async () => {
  const response = await handle.app.request("/v1/projects", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(folderProjectInput({ name: "Extension Upgrade Project" })),
  });
  return response.json();
};

describe("POST /v1/projects/:projectId/extensions/:instanceId/upgrade", () => {
  test("replaces an older marketplace extension with a newer compatible PSX version", async () => {
    const sourcePath = createTestExtensionSource({
      root: process.env.PSTDIO_HOME!,
      name: "pstdio-planner",
      displayName: "Project Planner",
      installName: "pstdio-planner",
      version: "1.0.0",
    });
    const loaded = await loadExtensionSource(sourcePath);
    const id = loaded.metadata.id;
    registry = Bun.serve({
      port: 0,
      fetch: () =>
        Response.json({
          versions: [
            {
              id,
              version: "2.0.0",
              sha256: "a".repeat(64),
              enginesPstdio: `^${legacyExtensionApi.apiVersion}`,
              withdrawn: false,
            },
          ],
        }),
    });
    const url = registry.url.origin;
    const ref = (version: string) => registrySourceRef({ registry: url, id, version });
    const installExtensionSource = mock(async () => {
      const manifestPath = join(sourcePath, "package.json");
      const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
      writeFileSync(manifestPath, JSON.stringify({ ...manifest, version: "2.0.0" }));
      const preparedRevision = await prepareExtensionRevision(sourcePath, { extensionApiMode: legacyExtensionApi });
      await acceptPreparedRevision(sourcePath, preparedRevision);
      return {
        check: { errorCount: 0 },
        installName: "pstdio-planner",
        manifest: { ...loaded.manifest, version: "2.0.0" },
        metadata: { ...loaded.metadata, version: "2.0.0" },
        source: {
          kind: "named" as const,
          name: "pstdio-planner",
          ref: ref("2.0.0"),
        },
        sourceHash: hashExtensionSource(sourcePath),
        targetPath: sourcePath,
        preparedRevision,
      };
    }).mockImplementationOnce(async () => {
      throw new ExtensionUpgradeNeedsReviewError();
    });

    handle = await createTestApp({
      databasePath: ":memory:",
      storageRoot: join(tempRoot, "storage"),
      harnessRegistry: createTestHarnessRegistry([]),
      release: { source: "registry", ref: `psx:${url}` },
      installExtensionSource: installExtensionSource as never,
    });
    const project = await createProject();
    const enabled = await handle.deps.extensionService.enableInstalledSourceForProject({
      displayName: loaded.metadata.displayName,
      extensionId: loaded.metadata.id,
      installName: "pstdio-planner",
      manifest: loaded.manifest,
      name: loaded.metadata.name,
      projectId: project.id,
      sourceHash: hashExtensionSource(sourcePath),
      sourceKind: "registry",
      sourceRef: ref("1.0.0"),
      sourcePath,
      version: "1.0.0",
    });

    const review = await handle.app.request(`/v1/projects/${project.id}/extensions/${enabled.instance.id}/upgrade`, {
      method: "POST",
    });

    expect(review.status).toBe(409);
    expect(await review.json()).toMatchObject({ code: "extension_upgrade_needs_review" });
    expect(
      (await handle.deps.extensionService.getProjectExtensionInstance(project.id, enabled.instance.id))?.installedSource
        .version,
    ).toBe("1.0.0");

    const response = await handle.app.request(`/v1/projects/${project.id}/extensions/${enabled.instance.id}/upgrade`, {
      method: "POST",
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      changed: true,
      extension: {
        canUpgrade: false,
        id: enabled.instance.id,
        status: "loaded",
        version: "2.0.0",
      },
    });
    expect(installExtensionSource).toHaveBeenCalledWith({
      extensionApiMode: legacyExtensionApi,
      force: true,
      installedSourcePath: sourcePath,
      registrySource: expect.objectContaining({ id, url }),
      installName: "pstdio-planner",
      upgradeFromVersion: "1.0.0",
      upgradeBase: {
        path: sourcePath,
        ref: ref("1.0.0"),
      },
      retainBackup: true,
      source: id,
    });
  });
});
