import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { legacyExtensionApi } from "pstdio-api-contracts/extension-host";
import { registrySourceRef } from "pstdio-extensions/distribution";
import { expectRejection } from "../../test-utils/expect-rejection";
import { fingerprintUpgradeWorkingTree } from "./extension-upgrade-working-tree";
import { installExtensionSource, removePathBestEffort } from "./install-extension-source";

// The host never runs package scripts and installs exactly what a shipped lockfile names.
const ownedCopyInstallArgs = ["install", "--frozen-lockfile", "--ignore-scripts", "--production"];
const sourceCheckoutInstallArgs = ["install", "--frozen-lockfile", "--ignore-scripts"];

let root: string;
let pstdioHome: string;
let source: string;
let target: string;

const writeExtension = (packageManager?: string) => {
  mkdirSync(source, { recursive: true });
  writeFileSync(
    join(source, "package.json"),
    JSON.stringify({
      name: "source-extension",
      version: "1.0.0",
      displayName: "Source Extension",
      publisher: "test",
      main: "./extension.ts",
      engines: { pstdio: `^${legacyExtensionApi.apiVersion}` },
      dependencies: { example: "1.0.0" },
      ...(packageManager ? { packageManager } : {}),
    }),
  );
  writeFileSync(join(source, "extension.ts"), "export default { commands: [] };");
};

const writeExistingInstall = () => {
  mkdirSync(join(target, "node_modules"), { recursive: true });
  writeFileSync(join(target, "extension.ts"), "export default { old: true };");
  writeFileSync(join(target, "old.txt"), "old");
};

beforeEach(() => {
  root = join(tmpdir(), `pstdio-extension-replacement-test-${crypto.randomUUID()}`);
  pstdioHome = join(root, "home");
  source = join(root, "source-extension");
  target = join(pstdioHome, "extensions", "source-extension");
  writeExtension();
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("installExtensionSource replacement", () => {
  test("concurrent missing-only installs return the source that won the shared target", async () => {
    const otherSource = join(root, "other-source");
    mkdirSync(otherSource);
    const manifest = JSON.parse(readFileSync(join(source, "package.json"), "utf8"));
    writeFileSync(join(otherSource, "package.json"), JSON.stringify({ ...manifest, version: "2.0.0" }));
    writeFileSync(join(otherSource, "extension.ts"), "export default { commands: [] };");
    const prepared = Promise.withResolvers<void>();
    let preparations = 0;
    const runCommand = async () => {
      if (++preparations === 2) prepared.resolve();
      await prepared.promise;
      return { exitCode: 0, stderr: "", stdout: "" };
    };
    const results = await Promise.all(
      [source, otherSource].map((source) =>
        installExtensionSource({
          source,
          installName: "source-extension",
          existsOk: true,
          env: { PSTDIO_HOME: pstdioHome },
          runCommand,
        }),
      ),
    );
    const installed = JSON.parse(readFileSync(join(target, "package.json"), "utf8"));
    expect(results.map((result) => result.metadata.version)).toEqual([installed.version, installed.version]);
    expect(results[0]!.sourceHash).toBe(results[1]!.sourceHash);
    expect(results.every((result) => result.targetPath === target && result.check.errorCount === 0)).toBe(true);
  });

  test("does not let cleanup errors replace the install result", async () => {
    const remove = mock(() => {
      throw new Error("cleanup failed");
    });

    expect(await removePathBestEffort("/locked/staging", remove)).toBeUndefined();
    expect(remove).toHaveBeenCalledWith("/locked/staging");
  });

  test("does not let asynchronous cleanup errors replace the install result", async () => {
    expect(
      await removePathBestEffort("/locked/staging", async () => {
        throw new Error("cleanup failed");
      }),
    ).toBeUndefined();
  });

  test("force=true replaces an existing install", async () => {
    writeExistingInstall();

    const result = await installExtensionSource({
      source,
      force: true,
      skipInstall: true,
      env: { PSTDIO_HOME: pstdioHome },
      homedir: () => "/unused",
    });

    expect(result.targetPath).toBe(target);
    expect(existsSync(join(target, "old.txt"))).toBe(false);
  });

  test("syncs a canonical repo-scoped development source in place", async () => {
    const repoPath = join(root, "repo");
    source = join(repoPath, ".pstdio", "extensions", "source-extension");
    target = source;
    writeExtension();
    const manifest = JSON.parse(readFileSync(join(source, "package.json"), "utf8"));
    writeFileSync(join(source, "package.json"), JSON.stringify({ ...manifest, pstdio: { scope: "repo" } }));
    mkdirSync(join(source, "node_modules", "example"), { recursive: true });
    writeFileSync(join(source, "user-edit.txt"), "preserve");

    const result = await installExtensionSource({
      force: true,
      reuseInstalledDependencies: true,
      source,
      repoPath,
      env: { PSTDIO_HOME: pstdioHome },
      homedir: () => "/unused",
    });

    expect(result.targetPath).toBe(source);
    expect(result.check.errorCount).toBe(0);
    expect(readFileSync(join(source, "user-edit.txt"), "utf8")).toBe("preserve");
    expect(existsSync(join(source, "node_modules", "example"))).toBe(true);
  });

  test("keeps the live install available while preparing its replacement", async () => {
    writeExistingInstall();
    const runCommand = mock(async (_file: string, _args: readonly string[], options: { cwd: string }) => {
      expect(options.cwd).not.toBe(target);
      expect(readFileSync(join(target, "extension.ts"), "utf8")).toContain("old: true");
      expect(existsSync(join(target, "old.txt"))).toBe(true);
      mkdirSync(join(options.cwd, "node_modules", "example"), { recursive: true });
      return { exitCode: 0, stderr: "", stdout: "" };
    });

    await installExtensionSource({
      source,
      force: true,
      env: { PSTDIO_HOME: pstdioHome },
      homedir: () => "/unused",
      runCommand,
    });

    expect(readFileSync(join(target, "extension.ts"), "utf8")).toContain("commands");
    expect(existsSync(join(target, "old.txt"))).toBe(false);
  });

  test("reuses package-local dependencies when dependency inputs are unchanged", async () => {
    writeExistingInstall();
    mkdirSync(join(target, "node_modules", "example"), { recursive: true });
    writeFileSync(join(target, "package.json"), readFileSync(join(source, "package.json")));
    const runCommand = mock(async () => ({ exitCode: 0, stderr: "", stdout: "" }));

    await installExtensionSource({
      source,
      force: true,
      reuseInstalledDependencies: true,
      env: { PSTDIO_HOME: pstdioHome },
      homedir: () => "/unused",
      runCommand,
    });

    expect(runCommand).not.toHaveBeenCalled();
    expect(existsSync(join(target, "node_modules", "example"))).toBe(true);
    expect(lstatSync(join(target, "node_modules")).isSymbolicLink()).toBe(false);
  });

  test("reuses a locked tree when version, host API, or runtime CLI metadata changes", async () => {
    writeExistingInstall();
    const previous = JSON.parse(readFileSync(join(source, "package.json"), "utf8"));
    previous.version = "0.48.0";
    previous.engines.pstdio = "^0.5.0";
    writeFileSync(join(target, "package.json"), JSON.stringify(previous));
    const current = JSON.parse(readFileSync(join(source, "package.json"), "utf8"));
    current.pstdio = { ...current.pstdio, runtimeCli: "example-cli" };
    writeFileSync(join(source, "package.json"), JSON.stringify(current));
    for (const directory of [target, source]) writeFileSync(join(directory, "bun.lock"), "same locked tree");
    mkdirSync(join(target, "node_modules", "example"), { recursive: true });
    const runCommand = mock(async () => ({ exitCode: 0, stderr: "", stdout: "" }));

    await installExtensionSource({
      source: "source-extension",
      preparedSource: { path: source, ref: "release" },
      upgradeFromVersion: previous.version,
      force: true,
      reuseInstalledDependencies: true,
      env: { PSTDIO_HOME: pstdioHome },
      runCommand,
    });

    expect(runCommand).not.toHaveBeenCalled();
    expect(JSON.parse(readFileSync(join(target, "package.json"), "utf8")).version).toBe("1.0.0");
    expect(lstatSync(join(target, "node_modules")).isDirectory()).toBe(true);
  });

  test("reinstalls dependencies when package inputs changed", async () => {
    writeExistingInstall();
    mkdirSync(join(target, "node_modules", "example"), { recursive: true });
    writeFileSync(join(target, "package.json"), readFileSync(join(source, "package.json")));
    writeFileSync(join(target, "bun.lock"), "old lock");
    writeFileSync(join(source, "bun.lock"), "new lock");
    const runCommand = mock(async (_file: string, _args: readonly string[], options: { cwd: string }) => {
      mkdirSync(join(options.cwd, "node_modules", "example"), { recursive: true });
      return { exitCode: 0, stderr: "", stdout: "" };
    });

    await installExtensionSource({
      force: true,
      reuseInstalledDependencies: true,
      source,
      env: { PSTDIO_HOME: pstdioHome },
      homedir: () => "/unused",
      runCommand,
    });

    expect(runCommand).toHaveBeenCalledWith("bun", sourceCheckoutInstallArgs, expect.anything());
    expect(existsSync(join(target, "node_modules", "example"))).toBe(true);
  });

  test("preserves the live install when replacement preparation fails", async () => {
    writeExistingInstall();

    await expectRejection(
      installExtensionSource({
        source,
        force: true,
        env: { PSTDIO_HOME: pstdioHome },
        homedir: () => "/unused",
        runCommand: mock(async () => ({ exitCode: 1, stderr: "registry unavailable", stdout: "" })),
      }),
    ).toThrow("Dependency install failed");

    expect(readFileSync(join(target, "extension.ts"), "utf8")).toContain("old: true");
    expect(readFileSync(join(target, "old.txt"), "utf8")).toBe("old");
    expect(readdirSync(pstdioHome).filter((name) => name.startsWith(".extension-install-"))).toEqual([]);
  });

  test("does not publish a new source when dependency installation fails", async () => {
    const runCommand = mock(async () => ({ exitCode: 1, stderr: "registry unavailable", stdout: "" }));

    await expectRejection(
      installExtensionSource({
        source,
        env: { PSTDIO_HOME: pstdioHome },
        homedir: () => "/unused",
        runCommand,
      }),
    ).toThrow("Dependency install failed");

    expect(existsSync(join(target, "extension.ts"))).toBe(false);
    expect(runCommand).toHaveBeenCalledWith("bun", ownedCopyInstallArgs, {
      cwd: expect.stringContaining(join(pstdioHome, ".extension-install-")),
      env: {},
    });
  });
});

test("a reviewed PSX release cannot inherit locally modified dependencies", async () => {
  writeExistingInstall();
  writeFileSync(join(target, "package.json"), readFileSync(join(source, "package.json")));
  mkdirSync(join(target, "node_modules", "example"), { recursive: true });
  const dependency = join(target, "node_modules", "example", "index.js");
  writeFileSync(dependency, "local edit");
  const ref = registrySourceRef({ registry: "https://example.test", id: "test.source-extension", version: "1.0.0" });
  const installed = await installExtensionSource({
    source: "source-extension",
    preparedSource: { path: source, ref },
    reviewedUpgrade: {
      workingFingerprint: fingerprintUpgradeWorkingTree(target),
      originalReleasePath: source,
      stagedFingerprint: fingerprintUpgradeWorkingTree(source),
    },
    force: true,
    reuseInstalledDependencies: true,
    env: { PSTDIO_HOME: pstdioHome },
    runCommand: async (_file, _args, { cwd }) => {
      mkdirSync(join(cwd, "node_modules", "example"), { recursive: true });
      writeFileSync(join(cwd, "node_modules", "example", "index.js"), "clean");
      return { exitCode: 0, stdout: "", stderr: "" };
    },
  });
  expect(installed.preparedRevision?.verifiedInstall?.ref).toBe(ref);
  expect(readFileSync(dependency, "utf8")).toBe("clean");
});
