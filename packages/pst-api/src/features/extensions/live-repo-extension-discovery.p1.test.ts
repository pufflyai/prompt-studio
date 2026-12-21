import { describe, expect } from "bun:test";
import { execSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { realpath } from "node:fs/promises";
import { join } from "node:path";
import { testProjectHome } from "../../test-utils/test-project-home";
import type { EndpointApp as AppHandle } from "../../test-utils/test-with-app";

// Use the running host's filesystem watcher to discover a new repository tool.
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

const writeExtension = (dir: string, name: string, version: string, apiVersion: string) => {
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({
      name,
      version,
      displayName: name,
      publisher: "pstdio",
      main: "./extension.ts",
      engines: { pstdio: `^${apiVersion}` },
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

describe("live repo-local extension discovery", () => {
  testProjectHome(
    "discovers a repo-local extension added after the API starts",
    async ({ open, root: tempRoot, mode }) => {
      const root = await realpath(tempRoot);
      const restoreEnv = setEnv({
        HOME: join(root, "home"),
        PSTDIO_WORKSPACES_PATH: join(root, "workspaces"),
      });

      let handle: AppHandle | undefined;

      try {
        handle = await open({ buildWebviews: false });
        await handle.startupSettled;
        const repoPath = createGitRepo(root, "live-repo");
        const project = await createProject(handle.app, repoPath);

        const repoExtensionsRoot = join(repoPath, ".pstdio", "extensions");
        const sourcePath = join(repoExtensionsRoot, "live-tool");

        expect(await handle.deps.installedExtensionSourcesService.getBySourcePath(sourcePath)).toBeNull();

        // Add the extension AFTER startup; the running root watcher should pick it up live.
        writeExtension(sourcePath, "live-tool", "1.0.0", mode.apiVersion);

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

        // A new release on disk must not override an explicit opt-out on restart.
        const instance = instances[0]!.instance;
        await handle.deps.extensionService.setProjectExtensionEnabled(instance.id, false);
        await handle.close();
        handle = undefined;
        writeExtension(sourcePath, "live-tool", "1.1.0", mode.apiVersion);
        const marker = join(root, "disabled-tool-ran");
        writeFileSync(
          join(sourcePath, "extension.ts"),
          `import { writeFileSync } from "node:fs";
          writeFileSync(${JSON.stringify(marker)},"ran");
          export default {};`,
        );
        handle = await open({ buildWebviews: false });
        await handle.startupSettled;
        // Disabled tools retain the accepted metadata without evaluating local edits.
        await handle.deps.extensionRuntimeCatalog.get(project.id);
        expect(existsSync(marker)).toBe(false);
        const reopened = await handle.deps.extensionService.listProjectExtensionInstances(project.id);
        expect(reopened).toMatchObject([
          {
            installedSource: { source_path: sourcePath, version: "1.0.0" },
            instance: { id: instance.id, enabled: false },
          },
        ]);
      } finally {
        try {
          await handle?.close();
        } finally {
          restoreEnv();
        }
      }
    },
    60_000,
  );
});
