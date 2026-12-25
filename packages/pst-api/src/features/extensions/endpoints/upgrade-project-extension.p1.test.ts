import { describe, expect, mock } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { openSqliteDatabase } from "pst-db/sqlite";
import { acceptPreparedRevision, prepareExtensionRevision } from "pst-extensions";
import { registrySourceRef } from "pst-extensions/distribution";
import { folderProjectInput } from "../../../test-utils/folder-project-input";
import { testProjectHome } from "../../../test-utils/test-project-home";
import type { EndpointApp } from "../../../test-utils/test-with-app";
import { createTestHarnessRegistry } from "../../harnesses/test-harness-registry";
import { hashExtensionSource, loadExtensionSource } from "../extension-runtime";
import { ExtensionUpgradeNeedsReviewError } from "../extension-upgrade-baseline";
import { createTestExtensionSource } from "../test-utils/create-test-extension-source";

const createProject = async (handle: EndpointApp) => {
  const response = await handle.app.request("/v1/projects", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(folderProjectInput({ name: "Extension Upgrade Project" })),
  });
  return response.json();
};

describe("POST /v1/projects/:projectId/extensions/:instanceId/upgrade", () => {
  testProjectHome(
    "replaces an older marketplace extension with a newer compatible PSX version",
    async ({ open, home, mode }) => {
      // This fixture represents an installed extension in an initialized home.
      if (mode.storage === "records") openSqliteDatabase({ home, experimental: true }).close();
      let handle: EndpointApp | undefined;
      const sourcePath = createTestExtensionSource({
        root: home,
        extensionApiMode: mode,
        name: "pstdio-planner",
        displayName: "Project Planner",
        installName: "pstdio-planner",
        version: "1.0.0",
      });
      const loaded = await loadExtensionSource(sourcePath, { extensionApiMode: mode });
      const id = loaded.metadata.id;
      const registry = Bun.serve({
        port: 0,
        fetch: () =>
          Response.json({
            versions: [
              {
                id,
                version: "2.0.0",
                sha256: "a".repeat(64),
                enginesPstdio: `^${mode.apiVersion}`,
                withdrawn: false,
              },
            ],
          }),
      });
      try {
        const url = registry.url.origin;
        const ref = (version: string) => registrySourceRef({ registry: url, id, version });
        const installExtensionSource = mock(async () => {
          const manifestPath = join(sourcePath, "package.json");
          const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
          writeFileSync(manifestPath, JSON.stringify({ ...manifest, version: "2.0.0" }));
          const preparedRevision = await prepareExtensionRevision(sourcePath, { extensionApiMode: mode });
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

        handle = await open({
          harnessRegistry: createTestHarnessRegistry([]),
          release: { source: "registry", ref: `psx:${url}` },
          installExtensionSource: installExtensionSource as never,
        });
        await handle.startupSettled;
        const project = await createProject(handle);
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

        const review = await handle.app.request(
          `/v1/projects/${project.id}/extensions/${enabled.instance.id}/upgrade`,
          {
            method: "POST",
          },
        );

        expect(review.status).toBe(409);
        expect(await review.json()).toMatchObject({ code: "extension_upgrade_needs_review" });
        expect(
          (await handle.deps.extensionService.getProjectExtensionInstance(project.id, enabled.instance.id))
            ?.installedSource.version,
        ).toBe("1.0.0");

        const response = await handle.app.request(
          `/v1/projects/${project.id}/extensions/${enabled.instance.id}/upgrade`,
          {
            method: "POST",
          },
        );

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
          extensionApiMode: mode,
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
      } finally {
        try {
          await handle?.close();
        } finally {
          await registry.stop(true);
        }
      }
    },
  );
});
