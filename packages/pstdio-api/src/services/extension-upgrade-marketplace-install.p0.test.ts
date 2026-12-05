import { describe, expect, mock, test } from "bun:test";
import { join, resolve } from "node:path";
import {
  type InstallExtensionSourceInput,
  RepoScopedExtensionNeedsProjectFolderError,
} from "../features/extensions/install-extension-source";
import { expectRejection } from "../test-utils/expect-rejection";
import { createExtensionUpgradeService } from "./extension-upgrade-service";

const repoToolsCatalog = {
  version: 1 as const,
  extensions: [
    {
      installName: "repo-tools",
      displayName: "Repo Tools",
      description: "Repository-owned tools.",
      origin: {
        kind: "git" as const,
        url: "https://github.com/pufflyai/prompt-studio",
        path: ".pstdio/extensions/repo-tools",
        ref: "{hostRelease}",
      },
      publisher: "pufflyai",
      default: false,
    },
  ],
};

describe("marketplace extension installation", () => {
  test("loads marketplace sources from the configured workspace release", async () => {
    const sourceRoot = resolve("/workspace/prompt-studio");
    const installExtensionSource = mock(async () => ({}) as never);
    const service = createExtensionUpgradeService({
      extensionService: {
        enableInstalledSourceForProject: async () => null as never,
        getInstalledSource: async () => null as never,
        getProjectExtensionInstance: async () => null as never,
        listProjectExtensionInstances: async () => [],
        assertInstalledSourceChoice: async () => {},
        registerInstalledSource: async () => null as never,
      },
      installExtensionSource,
      release: { source: "workspace", ref: "workspace-ref", root: sourceRoot },
      workspaceService: { getDefault: async () => null },
    });

    await service.prepareMarketplaceExtensionSource("pstdio-planner");

    expect(installExtensionSource).toHaveBeenCalledWith(
      expect.objectContaining({
        env: expect.objectContaining({
          PSTDIO_HOME: expect.stringContaining(join("cache", "extension-catalog")),
        }),
        force: true,
        installName: "pstdio-planner",
        reuseInstalledDependencies: true,
        skipInstall: true,
        source: join(sourceRoot, "extensions", "pstdio-planner"),
      }),
    );
  });

  test("previews use the selected origin and isolate each candidate on disk after the catalog changes", async () => {
    const initial = {
      ...repoToolsCatalog.extensions[0]!,
      extensionId: "acme.tools",
      origin: { ...repoToolsCatalog.extensions[0]!.origin, ref: "a".repeat(40) },
    };
    let entry = initial;
    const catalog = mock(async () => ({ version: 1 as const, extensions: [entry] }));
    const installExtensionSource = mock(async (input: InstallExtensionSourceInput) => {
      // The preview home has no catalog of its own.
      if (!input.originSource) throw new Error("No catalog available in preview home");
      expect(input.originSource).toEqual({ kind: "release", origin: entry.origin });
      expect(input.ref).toBe(entry.origin.ref);
      expect(input.expectedIdentity).toBe(entry.extensionId);
      return { targetPath: input.repoPath! } as never;
    });
    const service = createExtensionUpgradeService({
      catalog,
      extensionService: {} as never,
      installExtensionSource,
      release: { source: "git", ref: "host-ref" },
      workspaceService: { getDefault: async () => null },
    });
    const preview = () => service.prepareMarketplaceExtensionSource(entry.installName);

    const first = await preview();
    entry = { ...initial, origin: { ...initial.origin, path: "moved/tools" } };
    const moved = await preview();
    expect(moved.targetPath).not.toBe(first.targetPath);
    entry = { ...initial, origin: { ...initial.origin, ref: "b".repeat(40) } };
    const updated = await preview();
    expect(updated.targetPath).not.toBe(first.targetPath);
    entry = initial;
    expect(await preview()).toBe(first);
    expect(installExtensionSource).toHaveBeenCalledTimes(3);
    expect(catalog).toHaveBeenCalledTimes(4);
  });

  test("installs a repo-scoped marketplace extension from the current source checkout", async () => {
    const repoPath = resolve("/repos/project");
    const sourceRoot = resolve("/checkout/prompt-studio");
    const targetPath = join(repoPath, ".pstdio", "extensions", "repo-tools");
    const installed = {
      check: {} as never,
      installName: "repo-tools",
      manifest: { name: "repo-tools", pstdio: { scope: "repo" } },
      metadata: {
        id: "pstdio.repo-tools",
        name: "repo-tools",
        displayName: "Repo Tools",
        version: "0.1.0",
        enginesPstdio: "^0.1.0",
      },
      source: {
        kind: "local" as const,
        path: join(sourceRoot, ".pstdio", "extensions", "repo-tools"),
      },
      sourceHash: "source-hash",
      targetPath,
    };
    const result = {
      installedSource: {
        id: "installed-1",
        install_name: "repo-tools",
        extension_id: "pstdio.repo-tools",
        display_name: "Repo Tools",
        source_hash: "source-hash",
        source_kind: "local_path",
        source_path: targetPath,
        source_ref: null,
      },
      instance: {
        id: "instance-1",
        scope_id: "project-1",
        scope_type: "project",
        enabled: true,
      },
    };
    const installExtensionSource = mock(async () => installed as never);
    const enableInstalledSourceForProject = mock(async () => result as never);
    const service = createExtensionUpgradeService({
      catalog: repoToolsCatalog,
      extensionService: {
        enableInstalledSourceForProject,
        getInstalledSource: async () => null as never,
        getProjectExtensionInstance: async () => null as never,
        listProjectExtensionInstances: async () => [],
        assertInstalledSourceChoice: async () => {},
        registerInstalledSource: async () => {
          throw new Error("should not register");
        },
      },
      installExtensionSource,
      release: { source: "workspace", ref: "workspace-ref", root: sourceRoot },
      workspaceService: {
        getDefault: async () => ({
          id: "home",
          project_id: "project-1",
          root_path: repoPath,
          execution_kind: "local",
          provider_id: "pstdio.root",
          provider_state: "ready",
        }),
      },
    });

    expect(await service.installSource("project-1", { source: { kind: "catalog", name: "repo-tools" } })).toMatchObject(
      {
        installName: "repo-tools",
        targetPath,
      },
    );
    expect(installExtensionSource).toHaveBeenCalledWith(
      expect.objectContaining({
        force: undefined,
        installName: "repo-tools",
        repoPath,
        skipInstall: true,
        source: join(sourceRoot, ".pstdio", "extensions", "repo-tools"),
      }),
    );
  });

  test("reports that a repo-scoped extension needs a project with a local folder", async () => {
    const service = createExtensionUpgradeService({
      catalog: repoToolsCatalog,
      extensionService: {
        enableInstalledSourceForProject: async () => null as never,
        getInstalledSource: async () => null as never,
        getProjectExtensionInstance: async () => null as never,
        listProjectExtensionInstances: async () => [],
        assertInstalledSourceChoice: async () => {},
        registerInstalledSource: async () => null as never,
      },
      installExtensionSource: async () => {
        throw new RepoScopedExtensionNeedsProjectFolderError("pstdio.repo-tools");
      },
      release: { source: "workspace", ref: "workspace-ref", root: resolve("/checkout/prompt-studio") },
      workspaceService: { getDefault: async () => ({ root_path: null, execution_kind: "remote" }) },
    });

    await expectRejection(
      service.installSource("project-1", { source: { kind: "catalog", name: "repo-tools" } }),
    ).toBeInstanceOf(RepoScopedExtensionNeedsProjectFolderError);
  });
});
