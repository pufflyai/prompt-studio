import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import * as worktrees from "pstdio-wt";
import { namedSourceRef } from "../features/extensions/install-extension-source";
import { createExtensionUpgradeService, type ExtensionUpgradeServiceDeps } from "./extension-upgrade-service";

const ref = "a".repeat(40);
const source = (name: string, commit: string) => ({
  id: name,
  install_name: name,
  extension_id: `pstdio.${name}`,
  display_name: name,
  source_path: `/extensions/${name}`,
  source_ref: namedSourceRef(commit, name),
  source_hash: commit,
  source_kind: "git",
});
const canvas = source("canvas", ref);
const instance = { id: "instance", scope_id: "project", enabled: true };

// Exercise the release resolver even when the runner cannot launch system Git.
let restoreGit: () => void;
beforeEach(() => {
  const git = spyOn(worktrees, "isGitAvailable").mockResolvedValue(true);
  restoreGit = () => git.mockRestore();
});
afterEach(() => restoreGit());

const createService = (overrides: Partial<ExtensionUpgradeServiceDeps> = {}) =>
  createExtensionUpgradeService({
    release: { source: "git", ref },
    workspaceService: { getDefault: async () => null },
    extensionService: {
      getInstalledSource: async () => null as never,
      listProjectExtensionInstances: async () => [],
      installedSourceProjectIds: async () => [],
      getProjectExtensionInstance: async () =>
        ({ instance, installedSource: source("canvas", "d".repeat(40)) }) as never,
      assertInstalledSourceChoice: async () => {},
      registerInstalledSource: async () => canvas as never,
      enableInstalledSourceForProject: async () => {
        throw new Error("Must retain enablement");
      },
    },
    installExtensionSource: async () =>
      ({
        installName: "canvas",
        metadata: { id: "pstdio.canvas", displayName: "UI Canvas", version: "0.0.1" },
        manifest: { name: "canvas" },
        source: { kind: "named", name: "canvas", ref: canvas.source_ref },
        sourceHash: ref,
        targetPath: canvas.source_path,
      }) as never,
    ...overrides,
  });

test("a failed release lookup recovers after a successful upgrade", async () => {
  let first = true;
  const service = createService({
    release: { source: "git", ref: "nightly" },
    resolveReleaseCommit: async () => {
      if (first) {
        first = false;
        throw new Error("Registry temporarily unavailable");
      }
      return ref;
    },
  });
  expect(await service.canUpgrade(source("canvas", "d".repeat(40)))).toBe(true);
  await service.upgrade("project", "instance");
  expect(await service.canUpgrade(canvas)).toBe(false);
});

test("a successful upgrade rechecks a symbolic release that advanced during installation", async () => {
  let target = "e".repeat(40);
  const service = createService({
    release: { source: "git", ref: "nightly" },
    resolveReleaseCommit: async () => target,
    installExtensionSource: async () => {
      target = ref;
      return {
        installName: "canvas",
        metadata: { id: "pstdio.canvas", displayName: "UI Canvas", version: "0.0.1" },
        manifest: { name: "canvas" },
        source: { kind: "named", name: "canvas", ref: canvas.source_ref },
        sourceHash: ref,
        targetPath: canvas.source_path,
      } as never;
    },
  });
  await service.upgrade("project", "instance");
  expect(await service.canUpgrade(canvas)).toBe(false);
});
