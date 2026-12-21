import { describe, expect } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { openSqliteDatabase } from "pst-db/sqlite";
import { folderProjectInput } from "../../../test-utils/folder-project-input";
import { testWithProjectFixture } from "../../../test-utils/test-project-home";
import { createTestExtensionSource } from "../test-utils/create-test-extension-source";

const testCase = testWithProjectFixture((handle, tempRoot) => {
  const { app } = handle;
  const createProject = async (name: string) => {
    const response = await app.request("/v1/projects", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(folderProjectInput({ name })),
    });
    return response.json();
  };

  const enableBody = (sourcePath: string) => ({
    displayName: "Lab",
    extensionId: "test.lab",
    manifest: { id: "test.lab", name: "lab" },
    name: "lab",
    sourceHash: null,
    sourceKind: "local_path",
    sourcePath,
    sourceRef: null,
    version: "1.0.0",
  });

  const enableLab = (projectId: string, sourcePath: string) =>
    app.request(`/v1/projects/${projectId}/extensions/installed/lab/enable`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(enableBody(sourcePath)),
    });

  return { handle, tempRoot, createProject, enableLab };
});
describe("POST /v1/projects/:projectId/extensions/installed/:installName/enable", () => {
  testCase(
    "prefers this host's installed copy over the client-provided source path",
    async ({ handle, tempRoot, createProject, enableLab }) => {
      const project = await createProject("Own Home Wins");

      const ownCopy = createTestExtensionSource({
        extensionApiMode: handle.deps.extensionApiMode,
        displayName: "Lab",
        installName: "lab",
        name: "lab",
        root: join(tempRoot, "home"),
        version: "1.0.0",
      });
      const foreignCopy = createTestExtensionSource({
        extensionApiMode: handle.deps.extensionApiMode,
        displayName: "Lab",
        installName: "lab",
        name: "lab",
        root: join(tempRoot, "other-home"),
        version: "1.0.0",
      });

      const res = await enableLab(project.id, foreignCopy);
      expect(res.status).toBe(200);
      const body = await res.json();

      const instance = await handle.deps.extensionService.getProjectExtensionInstance(project.id, body.instanceId);
      expect(instance?.installedSource.source_path).toBe(ownCopy);
    },
  );

  testCase(
    "rejects a source installed under a different pst home",
    async ({ handle, tempRoot, createProject, enableLab }) => {
      const project = await createProject("Foreign Home Rejected");

      const foreignHome = join(tempRoot, "other-home");
      const foreignCopy = createTestExtensionSource({
        extensionApiMode: handle.deps.extensionApiMode,
        displayName: "Lab",
        installName: "lab",
        name: "lab",
        root: foreignHome,
        version: "1.0.0",
      });
      // Mark the other directory as a pst home.
      mkdirSync(join(foreignHome, "pstdio.db"), { recursive: true });

      const res = await enableLab(project.id, foreignCopy);

      expect(res.status).toBe(409);
      const body = await res.json();
      expect(body.error).toContain("PSTDIO_HOME");
    },
  );

  testCase(
    "rejects a source installed under a different SQLite home",
    async ({ handle, tempRoot, createProject, enableLab }) => {
      const project = await createProject("Foreign Home Rejected");

      const foreignHome = join(tempRoot, "other-home");
      mkdirSync(foreignHome);
      openSqliteDatabase({ home: foreignHome, experimental: true }).close();
      const foreignCopy = createTestExtensionSource({
        extensionApiMode: handle.deps.extensionApiMode,
        displayName: "Lab",
        installName: "lab",
        name: "lab",
        root: foreignHome,
        version: "1.0.0",
      });
      const res = await enableLab(project.id, foreignCopy);

      expect(res.status).toBe(409);
      const body = await res.json();
      expect(body.error).toContain("PSTDIO_HOME");
    },
  );

  testCase(
    "still enables arbitrary local sources outside any pst home",
    async ({ handle, tempRoot, createProject, enableLab }) => {
      const project = await createProject("Plain Local Source");

      const sourcePath = join(tempRoot, "elsewhere", "lab");
      mkdirSync(sourcePath, { recursive: true });
      writeFileSync(
        join(sourcePath, "package.json"),
        JSON.stringify({
          name: "lab",
          version: "1.0.0",
          publisher: "test",
          main: "./extension.ts",
          engines: { pstdio: `^${handle.deps.extensionApiMode.apiVersion}` },
        }),
      );
      writeFileSync(join(sourcePath, "extension.ts"), "export default {};\n");

      const res = await enableLab(project.id, sourcePath);

      expect(res.status).toBe(200);
    },
  );
});
