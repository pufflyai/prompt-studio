import { beforeAll, expect, test } from "bun:test";
import { type ChildProcess, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXTENSION_API_VERSION } from "pstdio-api-contracts/extension-kernel";
import { folderProjectInput } from "../helpers/folder-project";
import { writeExtensionInstallEnvironmentProbe, writeExtensionWithDependency } from "./extension-fixtures";
import { buildBinary, PACKAGED_BINARY_PATH } from "./packaged-helpers";
import { expectPackagedNativeActions, writeNativeActionsExtension } from "./packaged-native-actions-smoke";
import { expectPackagedNativeMarkdown, writeNativeMarkdownExtension } from "./packaged-native-markdown-smoke";
import { expectPackagedNavigation, writeNavigationExtension } from "./packaged-navigation-smoke";
import { expectPackagedSavedRecordings } from "./packaged-performance-smoke";
import { expectPackagedProjectComposition } from "./packaged-project-composition-smoke";
import { expectPackagedProjectChoices, writePackagedChoiceSources } from "./packaged-project-setup-smoke";
import { runtimeAuthorization, startPackagedServe, stopProcess } from "./packaged-serve-helpers";
import { PACKAGED_TEST_TIMEOUT } from "./packaged-test-timeout";
import {
  expectPackagedWorkspacePresentation,
  writeWorkspacePresentationExtension,
} from "./packaged-workspace-presentation-smoke";

const BUILD_TIMEOUT = 180_000;

beforeAll(() => {
  if (!process.env.E2E_PACKAGED_BINARY_PATH) {
    buildBinary();
  }
}, BUILD_TIMEOUT);

test.skipIf(process.platform !== "darwin")(
  "the packaged macOS watch process discovers an existing extension folder",
  async () => {
    const home = mkdtempSync(join(tmpdir(), "pstdio-packaged-watch-"));
    const path = join(home, "extensions");
    const attached = Promise.withResolvers<unknown>();
    const worker = Bun.spawn([PACKAGED_BINARY_PATH, "extension-watch-worker"], {
      env: { ...process.env, PSTDIO_HOME: home, BUN_BE_BUN: undefined },
      stdio: ["ignore", "ignore", "inherit"],
      ipc: (message: { id?: number; event?: { sourcePath?: string; attachment?: boolean } }) => {
        if (message.event?.attachment || message.id === 1) attached.resolve(message.event);
      },
    });
    try {
      mkdirSync(join(path, "tool"), { recursive: true });
      worker.send({
        id: 1,
        task: "watch.update",
        input: { id: "roots", kind: "roots", rows: [{ path, ownerRoot: home }] },
      });
      const result = await Promise.race([attached.promise, worker.exited.then((code) => ({ code }))]);
      expect(result).toMatchObject({ sourcePath: path, attachment: true });
    } finally {
      worker.kill("SIGKILL");
      await worker.exited;
      rmSync(home, { recursive: true, force: true });
    }
  },
  PACKAGED_TEST_TIMEOUT,
);

test(
  "serves the compiled dashboard at root and project routes with its bundled script",
  async () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "pstdio-dashboard-assets-"));
    let child: ChildProcess | undefined;
    try {
      const started = await startPackagedServe(tempRoot);
      child = started.child;
      for (const path of ["/", "/projects/dashboard-smoke/"]) {
        const response = await fetch(`${started.baseUrl}${path}`);
        expect(response.status).toBe(200);
        expect(response.headers.get("content-type")).toContain("text/html");
        const html = await response.text();
        expect(html).toContain('id="root"');
        const script = /<script[^>]+src="([^"]+)"/.exec(html)?.[1];
        expect(script).toBeDefined();
        const bundled = await fetch(new URL(script!, started.baseUrl));
        expect(bundled.status).toBe(200);
        expect(bundled.headers.get("content-type")).toContain("application/javascript");
        expect((await bundled.text()).length).toBeGreaterThan(0);
      }
    } finally {
      if (child) await stopProcess(child);
      rmSync(tempRoot, { recursive: true, force: true });
    }
  },
  PACKAGED_TEST_TIMEOUT,
);

test(
  "starts the bundled database worker and retains project data across a restart",
  async () => {
    const root = mkdtempSync(join(tmpdir(), "pstdio-packaged-database-worker-"));
    const log = join(root, "startup.jsonl");
    const env = { PSTDIO_LOG_LEVEL: "info", PSTDIO_LOG_PATH: log };
    let child: ChildProcess | undefined;
    try {
      const started = await startPackagedServe(root, env);
      child = started.child;
      const folder = join(root, "project");
      mkdirSync(folder);
      const name = "Database worker project";
      const created = await fetch(`${started.baseUrl}/v1/projects`, {
        method: "POST",
        headers: { ...runtimeAuthorization(started.descriptor), "content-type": "application/json" },
        body: JSON.stringify(folderProjectInput({ name }, folder)),
      });
      expect(created.status).toBe(201);
      const { id } = (await created.json()) as { id: string };
      await stopProcess(child);
      child = undefined;

      const reopened = await startPackagedServe(root, env);
      child = reopened.child;
      const project = await fetch(`${reopened.baseUrl}/v1/projects/${id}`, {
        headers: runtimeAuthorization(reopened.descriptor),
      });
      expect(project.status).toBe(200);
      expect(await project.json()).toMatchObject({ id, name });
      await stopProcess(child);
      child = undefined;

      const opened = readFileSync(log, "utf8")
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line) as { event?: string; thread?: string })
        .filter((entry) => entry.event === "db.open");
      expect(opened.map(({ thread }) => thread)).toEqual(["worker", "worker"]);
    } finally {
      if (child) await stopProcess(child);
      rmSync(root, { recursive: true, force: true });
    }
  },
  PACKAGED_TEST_TIMEOUT,
);

test(
  "exports saved performance recordings with monitoring stopped",
  expectPackagedSavedRecordings,
  PACKAGED_TEST_TIMEOUT,
);

test("includes extension development, smoke test, browser setup and update commands", () => {
  const fork = spawnSync(PACKAGED_BINARY_PATH, ["sessions", "fork", "--help"], { encoding: "utf8" });
  expect(fork.status).toBe(0);
  expect(fork.stdout).toContain("--id");
  const installBrowser = spawnSync(PACKAGED_BINARY_PATH, ["extensions", "install-browser", "--help"], {
    encoding: "utf8",
  });
  expect(installBrowser.status).toBe(0);
  expect(installBrowser.stdout).toContain("extensions install-browser");
  const testResult = spawnSync(PACKAGED_BINARY_PATH, ["extensions", "test", "--help"], { encoding: "utf8" });
  expect(testResult.status).toBe(0);
  const devResult = spawnSync(PACKAGED_BINARY_PATH, ["extensions", "dev", "--help"], { encoding: "utf8" });
  const updateResult = spawnSync(PACKAGED_BINARY_PATH, ["extensions", "update", "--help"], { encoding: "utf8" });

  expect(devResult.status).toBe(0);
  expect(devResult.stdout).toContain("extensions dev <source>");
  expect(updateResult.status).toBe(0);
  expect(updateResult.stdout).toContain("extensions update [name]");
});

test(
  "loads contributions from all four built-in extensions without Git or PSX",
  async () => {
    const home = mkdtempSync(join(tmpdir(), "pstdio-disconnected-"));
    let child: ChildProcess | null = null;
    try {
      // The backend worker supervisor needs process inspection tools.
      const system = join(process.env.SystemRoot ?? "C:\\Windows", "System32");
      const bin =
        process.platform === "win32" ? `${system};${join(system, "WindowsPowerShell", "v1.0")}` : join(home, "bin");
      if (process.platform !== "win32") {
        mkdirSync(bin);
        symlinkSync(Bun.which("ps")!, join(bin, "ps"));
      }
      expect(Bun.which("git", { PATH: bin })).toBeNull();
      const host = await startPackagedServe(home, {
        PATH: bin,
        PSTDIO_DEFAULT_EXTENSIONS: "",
        PSTDIO_EXTENSION_RELEASE_REF: "psx:http://127.0.0.1:9",
        HTTPS_PROXY: "http://127.0.0.1:9",
        NPM_CONFIG_REGISTRY: "http://127.0.0.1:9",
      });
      child = host.child;
      const headers = { ...runtimeAuthorization(host.descriptor), "content-type": "application/json" };
      const folder = join(home, "project");
      mkdirSync(folder);
      const created = await fetch(`${host.baseUrl}/v1/projects`, {
        method: "POST",
        headers,
        body: JSON.stringify(folderProjectInput({ name: "Disconnected" }, folder)),
      });
      expect(created.status).toBe(201);
      const { id } = await created.json();
      const inventory = await fetch(`${host.baseUrl}/v1/projects/${id}/extensions`, {
        headers: { ...headers, "x-pstdio-catalog-origins": "registry" },
      });
      expect(inventory.status).toBe(200);
      const { extensions, marketplace, marketplaceError } = await inventory.json();
      expect(marketplace).toEqual([]);
      expect(marketplaceError).toBeTruthy();
      for (const extensionId of ["pstdio.home", "pstdio.session-browser", "pstdio.onboarding", "pstdio.skills"])
        expect(extensions).toContainEqual(expect.objectContaining({ extensionId, enabled: true }));
      const ui = await fetch(`${host.baseUrl}/v1/projects/${id}/extensions/ui`, { headers });
      expect(ui.status).toBe(200);
      const { pages, projectSetups, skills } = await ui.json();
      expect(pages).toContainEqual(expect.objectContaining({ extensionId: "pstdio.home" }));
      expect(pages).toContainEqual(expect.objectContaining({ extensionId: "pstdio.session-browser" }));
      expect(projectSetups).toContainEqual(expect.objectContaining({ extensionId: "pstdio.onboarding" }));
      expect(skills).toContainEqual(expect.objectContaining({ extensionId: "pstdio.skills", localId: "pstdio" }));
    } finally {
      if (child) await stopProcess(child);
      rmSync(home, { recursive: true, force: true });
    }
  },
  PACKAGED_TEST_TIMEOUT,
);

test(
  "loads default extensions for concurrent projects, native actions and selected Coding tools",
  async () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "pstdio-packaged-serve-"));
    let child: ChildProcess | null = null;

    try {
      const extensionSource = writeExtensionWithDependency(tempRoot, `^0.0.9 || ^${EXTENSION_API_VERSION}`);
      const installEnvironmentProbe = writeExtensionInstallEnvironmentProbe(tempRoot);
      const navigationProbe = writeNavigationExtension(tempRoot);
      const nativeActions = writeNativeActionsExtension(tempRoot);
      const otherNativeActions = writeNativeActionsExtension(join(tempRoot, "other-source"), "other");
      writePackagedChoiceSources(tempRoot);
      const started = await startPackagedServe(tempRoot, {
        PSTDIO_EXTENSION_RELEASE_REF: "psx:http://127.0.0.1:9",
        PSTDIO_DEFAULT_EXTENSIONS: JSON.stringify([
          { source: extensionSource, installName: "dep-ext", skipInstall: true },
          { source: installEnvironmentProbe, installName: "install-env-probe" },
          { source: navigationProbe, installName: "navigation-probe" },
          { source: writeWorkspacePresentationExtension(tempRoot), installName: "workspace-presentation" },
          { source: nativeActions, installName: "native-actions" },
          { source: writeNativeMarkdownExtension(tempRoot), installName: "native-markdown" },
          { source: otherNativeActions, installName: "other-native-actions" },
        ]),
        HTTPS_PROXY: "http://127.0.0.1:9",
        NPM_CONFIG_REGISTRY: "http://127.0.0.1:9",
        NPM_TOKEN: "registry-secret",
        GITHUB_TOKEN: "source-control-secret",
        OPENAI_API_KEY: "provider-secret",
      });
      child = started.child;

      const capacityUrl = `${started.baseUrl}/v1/workspaces/capacity`;
      const capacityHeaders = { ...runtimeAuthorization(started.descriptor), "content-type": "application/json" };
      const initialCapacity = await fetch(capacityUrl, { headers: capacityHeaders });
      expect(initialCapacity.status).toBe(200);
      expect(await initialCapacity.json()).toMatchObject({ activeCount: 0, limit: null });
      for (const limit of [1, null]) {
        const updated = await fetch(capacityUrl, {
          method: "PATCH",
          headers: capacityHeaders,
          body: JSON.stringify({ limit }),
        });
        expect(updated.status).toBe(200);
        expect(await updated.json()).toMatchObject({ activeCount: 0, limit });
      }

      const projectFolder = join(tempRoot, "project");
      const peerFolder = join(tempRoot, "peer-project");
      mkdirSync(projectFolder, { recursive: true });
      mkdirSync(peerFolder, { recursive: true });
      const [createRes, peerRes] = await Promise.all(
        [projectFolder, peerFolder].map((folder) =>
          fetch(`${started.baseUrl}/v1/projects`, {
            method: "POST",
            headers: { ...runtimeAuthorization(started.descriptor), "content-type": "application/json" },
            body: JSON.stringify(folderProjectInput({ name: "packaged-extension-project" }, folder)),
          }),
        ),
      );
      expect(createRes.status).toBe(201);
      expect(peerRes.status).toBe(201);

      const project = (await createRes.json()) as { id: string };
      const peer = (await peerRes.json()) as { id: string };
      await expectPackagedProjectChoices(
        started.baseUrl,
        runtimeAuthorization(started.descriptor),
        project.id,
        peer.id,
        tempRoot,
      );
      const inventory = await fetch(`${started.baseUrl}/runtime/diagnostics/extensions`, {
        headers: runtimeAuthorization(started.descriptor),
      });
      expect(inventory.status).toBe(200);
      const records = await inventory.json();
      expect(records).toContainEqual(expect.objectContaining({ source: "local_path" }));
      expect(JSON.stringify(records)).not.toContain(projectFolder);
      const peerExtensions = await fetch(`${started.baseUrl}/v1/projects/${peer.id}/extensions`, {
        headers: runtimeAuthorization(started.descriptor),
      });
      expect(peerExtensions.status).toBe(200);
      expect((await peerExtensions.json()).extensions).toContainEqual(
        expect.objectContaining({ enabled: true, installName: "dep-ext" }),
      );
      const extensionsRes = await fetch(`${started.baseUrl}/v1/projects/${project.id}/extensions`, {
        headers: runtimeAuthorization(started.descriptor),
      });
      expect(extensionsRes.status).toBe(200);

      const body = (await extensionsRes.json()) as {
        extensions: Array<{ enabled: boolean; installName: string; name: string }>;
        marketplace: Array<{ extensionId?: string; icon?: string; extensionPack?: string[] }>;
      };
      expect(body.marketplace).toEqual([]);
      const extension = body.extensions.find((entry) => entry.installName === "dep-ext");

      expect(extension).toMatchObject({
        enabled: true,
        name: "dep-ext",
      });
      await expectPackagedProjectComposition({
        projectFolder,
        projectId: project.id,
        baseUrl: started.baseUrl,
        headers: runtimeAuthorization(started.descriptor),
      });
      await expectPackagedNativeActions({
        projectFolder,
        baseUrl: started.baseUrl,
        projectId: project.id,
        headers: runtimeAuthorization(started.descriptor),
      });
      await expectPackagedNativeMarkdown({
        projectFolder,
        baseUrl: started.baseUrl,
        projectId: project.id,
        headers: runtimeAuthorization(started.descriptor),
      });
      await expectPackagedWorkspacePresentation({
        baseUrl: started.baseUrl,
        projectId: project.id,
        headers: runtimeAuthorization(started.descriptor),
      });
      await expectPackagedNavigation({
        baseUrl: started.baseUrl,
        projectId: project.id,
        headers: runtimeAuthorization(started.descriptor),
      });

      // Even trusted dependency scripts must not run during an extension install.
      expect(existsSync(join(tempRoot, "install-env.json"))).toBe(false);
    } finally {
      if (child) {
        await stopProcess(child);
      }
      rmSync(tempRoot, { recursive: true, force: true });
    }
  },
  PACKAGED_TEST_TIMEOUT,
);

test("packaged CLI exposes Cloud project copy and deletion commands", () => {
  const help = spawnSync(PACKAGED_BINARY_PATH, ["projects", "--help"], { encoding: "utf8" });
  expect(help.status).toBe(0);
  for (const [command, flag] of [
    ["delete-local", "--discard-unsynced"],
    ["download"],
    ["delete-cloud", "--confirm"],
    ["deletion-status"],
    ["list", "--cloud"],
  ] as const) {
    expect(help.stdout).toContain(`pstdio projects ${command}`);
    const subcommand = spawnSync(PACKAGED_BINARY_PATH, ["projects", command, "--help"], { encoding: "utf8" });
    expect(subcommand.status).toBe(0);
    expect(subcommand.stdout.split("\n")[0]).toBe(
      command === "list" ? "pstdio projects list" : `pstdio projects ${command} <project-id>`,
    );
    if (flag) expect(subcommand.stdout).toContain(flag);
  }
});

test("packaged CLI includes automation and machine authentication", () => {
  const result = spawnSync(PACKAGED_BINARY_PATH, ["--help"], { encoding: "utf8" });

  expect(result.status).toBe(0);
  expect(result.stdout).toContain("pstdio automation [command]");
  expect(result.stdout).toContain("pstdio auth [command]");

  // Reads only this device's desktop app, so an empty home starts no runtime.
  const home = mkdtempSync(join(tmpdir(), "packaged-performance-"));
  const performance = spawnSync(PACKAGED_BINARY_PATH, ["performance"], {
    encoding: "utf8",
    env: { ...process.env, PSTDIO_HOME: home },
  });
  expect(performance.status).not.toBe(0);
  expect(performance.stdout).toBe("");
  expect(existsSync(join(home, "runtime.json"))).toBe(false);
  rmSync(home, { recursive: true, force: true });
});

test(
  "the sidecar logs a mapped failure and can export diagnostics before startup",
  () => {
    const home = mkdtempSync(join(tmpdir(), "packaged-diagnostics-"));
    try {
      const log = join(home, "logs.jsonl");
      const env = {
        ...process.env,
        PSTDIO_HOME: home,
        PSTDIO_LOG_PATH: log,
        PSTDIO_API_TOKEN: "",
        PSTDIO_LOG_TARGETS: "file",
      };
      const result = spawnSync(PACKAGED_BINARY_PATH, ["serve", "--foreground", "--host", "192.0.2.1"], {
        env,
        timeout: 10_000,
      });
      expect(result.status).toBe(1);
      const entry = readFileSync(log, "utf8")
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line))
        .find((row) => row.event === "serve.startup.error");
      expect(entry.err.stack).toMatch(/listen-host\.ts:\d+/);
      const out = join(home, "bundle.zip");
      expect(
        spawnSync(PACKAGED_BINARY_PATH, ["diagnostics", "export", "--out", out], { env, timeout: 10_000 }).status,
      ).toBe(0);
      expect(readFileSync(out).subarray(0, 2).toString()).toBe("PK");
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  },
  PACKAGED_TEST_TIMEOUT,
);
