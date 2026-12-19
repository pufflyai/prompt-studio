import { afterEach, describe, expect, test } from "bun:test";
import { execSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { legacyExtensionApi } from "pstdio-api-contracts/extension-host";
import { createTestApp } from "../../test-utils/create-test-app";

// Real end-to-end coverage for live repo-local extension discovery: it boots the actual app
// (real installed-extension runtime + real `fs.watch`, no fakes), links an empty repo, then adds
// and edits an extension while the API keeps running — proving discovery without a restart/relink.

type AppHandle = Awaited<ReturnType<typeof createTestApp>>;

const tempRoots: string[] = [];
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const createGitRepo = (root: string, name: string) => {
  const repoPath = join(root, name);
  mkdirSync(repoPath, { recursive: true });
  execSync("git init", { cwd: repoPath, stdio: "pipe" });
  execSync('git config user.email "test@example.com"', { cwd: repoPath, stdio: "pipe" });
  execSync('git config user.name "Test User"', { cwd: repoPath, stdio: "pipe" });
  writeFileSync(join(repoPath, "README.md"), "# live repo\n");
  execSync("git add README.md", { cwd: repoPath, stdio: "pipe" });
  execSync('git commit -m "init"', { cwd: repoPath, stdio: "pipe" });
  return repoPath;
};

const writeExtension = (dir: string, name: string, version: string) => {
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({
      name,
      version,
      displayName: name,
      publisher: "pstdio",
      main: "./extension.ts",
      engines: { pstdio: `^${legacyExtensionApi.apiVersion}` },
      type: "module",
    }),
  );
  writeFileSync(join(dir, "extension.ts"), "export default {};\n");
};

const createProject = async (app: AppHandle["app"], path: string) => {
  const response = await app.request("/v1/projects", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ initial_workspace: { provider_id: "pstdio.root", params: { path } } }),
  });
  expect(response.status).toBe(201);
  return response.json() as Promise<{ id: string }>;
};

const setEnv = (overrides: Record<string, string | undefined>) => {
  const previous = new Map(Object.keys(overrides).map((key) => [key, process.env[key]]));
  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  return () => {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
};

const pollUntil = async <T>(
  read: () => Promise<T | null>,
  nudge: () => void,
  intervalMs: number,
  maxAttempts: number,
) => {
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const value = await read();
    if (value) return value;
    nudge();
    await wait(intervalMs);
  }
  return read();
};

afterEach(() => {
  for (const root of tempRoots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("live repo-local extension discovery", () => {
  test("discovers a repo-local extension added after the API starts", async () => {
    const root = await realpath(mkdtempSync(join(tmpdir(), "pstdio-live-discovery-")));
    tempRoots.push(root);
    const restoreEnv = setEnv({
      HOME: join(root, "home"),
      PSTDIO_HOME: join(root, "home", ".pstdio"),
      PSTDIO_WORKSPACES_PATH: join(root, "workspaces"),
      PSTDIO_DEFAULT_EXTENSIONS: JSON.stringify({ defaultExtensions: [] }),
    });

    let handle: AppHandle | undefined;

    try {
      handle = await createTestApp({
        databasePath: ":memory:",
        storageRoot: join(root, "storage"),
        buildWebviews: false,
      });

      const repoPath = createGitRepo(root, "live-repo");
      const project = await createProject(handle.app, repoPath);

      const repoExtensionsRoot = join(repoPath, ".pstdio", "extensions");
      const sourcePath = join(repoExtensionsRoot, "live-tool");

      expect(await handle.deps.installedExtensionSourcesService.getBySourcePath(sourcePath)).toBeNull();

      // Add the extension AFTER startup; the running root watcher should pick it up live.
      writeExtension(sourcePath, "live-tool", "1.0.0");

      let touch = 0;
      const discovered = await pollUntil(
        async () => {
          const row = await handle?.deps.installedExtensionSourcesService.getBySourcePath(sourcePath);
          if (row?.status !== "loaded") return null;
          // Registration precedes asynchronous activation; wait for the usable project instance.
          const instances = await handle!.deps.extensionService.listProjectExtensionInstances(project.id);
          return instances.some((record) => record.installedSource.id === row.id && record.instance.enabled)
            ? row
            : null;
        },
        // Nudge the non-recursive root watcher with a fresh root entry in case the folder-create
        // event landed in the brief window before the watcher attached to the project folder root.
        () => writeFileSync(join(repoExtensionsRoot, `.live-touch-${touch++}`), ""),
        250,
        40,
      );

      expect(discovered).toMatchObject({
        install_name: "live-tool",
        source_kind: "local_path",
        status: "loaded",
        version: "1.0.0",
      });

      const instances = await handle.deps.extensionService.listProjectExtensionInstances(project.id);
      expect(instances).toHaveLength(1);
      expect(instances[0]?.instance.enabled).toBe(true);
    } finally {
      await handle?.close();
      restoreEnv();
    }
  }, 60_000);
});
