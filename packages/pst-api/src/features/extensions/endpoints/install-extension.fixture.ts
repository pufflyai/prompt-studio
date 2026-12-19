import { afterAll, beforeAll } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { legacyExtensionApi } from "pstdio-api-contracts/extension-host";

import { createTestApp } from "../../../test-utils/create-test-app";
import { folderProjectInput } from "../../../test-utils/folder-project-input";

type AppHandle = Awaited<ReturnType<typeof createTestApp>>;

export const installFixture = () => {
  let handle: AppHandle;
  let tempRoot: string;
  let originalDefaultExtensions: string | undefined;
  let originalPstdioHome: string | undefined;

  beforeAll(async () => {
    originalDefaultExtensions = process.env.PSTDIO_DEFAULT_EXTENSIONS;
    originalPstdioHome = process.env.PSTDIO_HOME;
    tempRoot = mkdtempSync(join(tmpdir(), "pstdio-api-add-local-extension-test-"));
    process.env.PSTDIO_DEFAULT_EXTENSIONS = "[]";
    process.env.PSTDIO_HOME = join(tempRoot, "pstdio-home");
    handle = await createTestApp({ databasePath: ":memory:", storageRoot: join(tempRoot, "storage") });
  });

  afterAll(async () => {
    await handle.close();
    if (originalDefaultExtensions === undefined) delete process.env.PSTDIO_DEFAULT_EXTENSIONS;
    else process.env.PSTDIO_DEFAULT_EXTENSIONS = originalDefaultExtensions;
    if (originalPstdioHome === undefined) delete process.env.PSTDIO_HOME;
    else process.env.PSTDIO_HOME = originalPstdioHome;
    rmSync(tempRoot, { recursive: true, force: true });
  });

  const createProject = async (name: string) => {
    const input = folderProjectInput({ name });
    const response = await handle.app.request("/v1/projects", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    });
    const project = (await response.json()) as { id: string };
    return { id: project.id, repoPath: realpathSync.native(input.initial_workspace.params.path) };
  };

  const packageJson = (name: string) =>
    JSON.stringify({
      name,
      version: "1.0.0",
      displayName: "Dropped Extension",
      publisher: "test",
      main: "./extension.ts",
      pstdio: { scope: "repo" },
      engines: { pstdio: `^${legacyExtensionApi.apiVersion}` },
    });

  const extensionFiles = (name: string) => ({
    "package.json": packageJson(name),
    "extension.ts": 'import "./src/title";\n\nexport default {};\n',
    "src/title.ts": 'export const title = "Dropped";\n',
  });

  const addFolder = (
    projectId: string,
    name: string,
    files: Record<string, string>,
    options: Record<string, string> = {},
  ) => {
    const body = new FormData();
    body.append("kind", "upload");
    body.append("installName", name);
    body.append("folderName", name);
    body.append("skipInstall", "true");
    for (const [key, value] of Object.entries(options)) body.set(key, value);
    for (const [path, content] of Object.entries(files)) body.append("files", new File([content], path));
    return handle.app.request(`/v1/projects/${projectId}/extensions/install`, { method: "POST", body });
  };

  return {
    createProject,
    packageJson,
    extensionFiles,
    addFolder,
    get handle() {
      return handle;
    },
    get tempRoot() {
      return tempRoot;
    },
  };
};
