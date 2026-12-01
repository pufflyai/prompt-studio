import { describe, expect, mock, test } from "bun:test";
import { join } from "node:path";
import { EXTENSION_API_VERSION } from "pstdio-api-contracts/extension-kernel";
import type { BundledExtensionSources } from "pstdio-extensions/distribution";
import { packagedExtensionCatalog } from "../features/extensions/extension-catalog";
import { namedSourceRef } from "../features/extensions/install-extension-source";
import { expectRejection } from "../test-utils/expect-rejection";
import { parseExtensionSourceRef, resolveExtensionReleaseCommit } from "./extension-source-ref";
import { createExtensionUpgradeService } from "./extension-upgrade-service";
import { ExtensionUpgradeUnavailableError } from "./extension-upgrade-unavailable-error";

const instance = {
  id: "instance-1",
  scope_id: "project-1",
  scope_type: "project",
  enabled: true,
};

const installedSource = {
  id: "installed-1",
  install_name: "pstdio-planner",
  extension_id: "pstdio.planner",
  display_name: "Project Planner",
  source_hash: "old-hash",
  source_kind: "git",
  source_path: "/home/user/.pstdio/extensions/pstdio-planner",
  source_ref: namedSourceRef("0".repeat(40), "pstdio-planner"),
};

const installed = {
  check: {} as never,
  installName: "pstdio-planner",
  manifest: { name: "pstdio-planner" },
  metadata: {
    id: "pstdio.planner",
    name: "pstdio-planner",
    displayName: "Project Planner",
    version: "0.8.0",
    enginesPstdio: "^0.1.0",
  },
  source: {
    kind: "named" as const,
    name: "pstdio-planner",
    ref: namedSourceRef("b".repeat(40), "pstdio-planner"),
  },
  sourceHash: "new-hash",
  targetPath: "/home/user/.pstdio/extensions/pstdio-planner",
};

const idleExtensionService = {
  enableInstalledSourceForProject: async () => {
    throw new Error("should not enable");
  },
  getInstalledSource: async () => null as never,
  getProjectExtensionInstance: async () => null as never,
  listProjectExtensionInstances: async () => [],
  assertInstalledSourceChoice: async () => {},
  registerInstalledSource: async () => {
    throw new Error("should not register");
  },
};

const emptyWorkspaceService = { getDefault: async () => null };

test("upgrades an incompatible Codex harness from the running source checkout", async () => {
  const releaseCommit = "d".repeat(40);
  const resolveReleaseCommit = mock(async () => releaseCommit);
  const codex = {
    ...installedSource,
    install_name: "harness-codex",
    extension_id: "pstdio.harness-codex",
    source_path: "/home/user/.pstdio/extensions/harness-codex",
    version: "0.48.0",
    manifest_json: { name: "harness-codex", enginesPstdio: "^0.4.0 || ^0.5.0" },
    source_ref: namedSourceRef(releaseCommit, "harness-codex"),
  };
  const install = mock(async () => ({
    ...installed,
    installName: codex.install_name,
    metadata: { ...installed.metadata, id: codex.extension_id, enginesPstdio: `^${EXTENSION_API_VERSION}` },
    source: { kind: "local" as const, path: "/workspace/repo/extensions/harness-codex" },
  }));
  const service = createExtensionUpgradeService({
    extensionService: {
      ...idleExtensionService,
      getProjectExtensionInstance: async () => ({ instance, installedSource: codex }) as never,
      registerInstalledSource: async () =>
        ({ ...codex, source_hash: installed.sourceHash, source_ref: null, source_kind: "local_path" }) as never,
    },
    installExtensionSource: install,
    release: { source: "workspace", ref: "pstdio@0.48.0", root: "/workspace/repo" },
    resolveReleaseCommit,
    workspaceService: emptyWorkspaceService,
  });
  expect(await service.canUpgrade(codex)).toBe(true);
  expect(await service.upgrade("project-1", instance.id)).toMatchObject({ changed: true, instance });
  expect(install).toHaveBeenCalledWith(
    expect.objectContaining({
      source: "/workspace/repo/extensions/harness-codex",
      installedSourcePath: codex.source_path,
      upgradeFromVersion: "0.48.0",
      retainBackup: true,
    }),
  );
  expect(resolveReleaseCommit).not.toHaveBeenCalled();
});

describe("extension upgrade service", () => {
  test("a host extension the release catalog no longer lists has no upgrade", async () => {
    const resolveReleaseCommit = mock(async () => "f".repeat(40));
    const service = createExtensionUpgradeService({
      extensionService: idleExtensionService,
      release: { source: "git", ref: "pstdio@0.48.0" },
      resolveReleaseCommit,
      workspaceService: emptyWorkspaceService,
    });
    // Git Workspaces was merged into Workspaces; its folder no longer exists at the release.
    const retired = {
      ...installedSource,
      install_name: "git-workspaces",
      source_ref: namedSourceRef("0".repeat(40), "pstdio-planner").replace(
        "#extensions/pstdio-planner",
        "#extensions/git-workspaces",
      ),
    };
    expect(await service.canUpgrade(retired)).toBe(false);
    expect(await service.canUpgrade({ ...retired, source_ref: retired.source_ref.replace("#", ".git#") })).toBe(false);
    expect(resolveReleaseCommit).not.toHaveBeenCalled();
    // A host folder that still exists keeps its upgrade even without a catalog entry.
    const unlisted = {
      ...retired,
      install_name: "requirement-book",
      source_ref: retired.source_ref.replace("#extensions/git-workspaces", "#extensions/requirement-book"),
    };
    expect(await service.canUpgrade(unlisted)).toBe(true);
  });

  test("resolves an annotated release tag to its commit", async () => {
    const releaseCommit = "b".repeat(40);
    const run = mock(async () => ({
      exitCode: 0,
      stderr: "",
      stdout: `${"a".repeat(40)}\trefs/tags/pstdio@0.27.0\n${releaseCommit}\trefs/tags/pstdio@0.27.0^{}\n`,
    }));

    expect(
      await resolveExtensionReleaseCommit(
        "https://example.com/extensions.git",
        "pstdio@0.27.0",
        "extensions/demo",
        run,
      ),
    ).toBe(releaseCommit);
    expect(run).toHaveBeenCalledWith(
      expect.stringMatching(/git(?:\.exe)?$/),
      expect.arrayContaining(["https://example.com/extensions.git"]),
      expect.any(Object),
    );
  });

  test("ends git options before the remote URL and allows only https and file transport", async () => {
    const run = mock(async () => ({ exitCode: 0, stderr: "", stdout: `${"c".repeat(40)}\trefs/heads/main\n` }));

    await resolveExtensionReleaseCommit("https://example.com/extensions.git", "main", "extensions/demo", run);

    expect(run).toHaveBeenCalledWith(
      expect.stringMatching(/git(?:\.exe)?$/),
      [
        "-c",
        "protocol.allow=never",
        "-c",
        "protocol.https.allow=always",
        "-c",
        "protocol.file.allow=always",
        "ls-remote",
        "--",
        "https://example.com/extensions.git",
        "refs/tags/main^{}",
        "refs/tags/main",
        "refs/heads/main",
      ],
      expect.any(Object),
    );
  });

  test("ignores a recorded source whose origin is not an https or file URL", () => {
    const commit = "d".repeat(40);

    expect(parseExtensionSourceRef(`--upload-pack=touch /tmp/probe;@${commit}#extensions/x`)).toBeNull();
    expect(parseExtensionSourceRef(`ext::sh -c touch% /tmp/probe@${commit}#extensions/x`)).toBeNull();
    expect(parseExtensionSourceRef(`https://example.com/extensions.git@${commit}#extensions/x`)).toEqual({
      commit,
      path: "extensions/x",
      url: "https://example.com/extensions.git",
    });
  });

  test("does not offer an upgrade when the installed source matches the host release", async () => {
    const releaseCommit = "a".repeat(40);
    const resolveReleaseCommit = mock(async () => releaseCommit);
    const service = createExtensionUpgradeService({
      extensionService: idleExtensionService,
      release: { source: "git", ref: releaseCommit },
      resolveReleaseCommit,
      workspaceService: emptyWorkspaceService,
    });

    const result = await service.canUpgrade({
      ...installedSource,
      source_ref: namedSourceRef(releaseCommit, installedSource.install_name),
    });

    expect(result).toBe(false);
    expect(resolveReleaseCommit).not.toHaveBeenCalled();
  });

  test("offers the pinned bundled source and preserves the newer extension version", async () => {
    const ref = "b".repeat(40);
    const previous = "a".repeat(40);
    const origin = packagedExtensionCatalog.extensions.find((entry) => entry.installName === "planner")!.origin;
    const manifest: BundledExtensionSources = {
      ref,
      commit: "b".repeat(40),
      sources: [
        {
          ...origin,
          installName: "pstdio-planner",
          id: "pstdio.planner",
          version: "1.0.0",
          sha256: "c".repeat(64),
        },
      ],
    };
    const file = new File([JSON.stringify(manifest)], "extension-sources/manifest.json");
    const files = Bun.embeddedFiles as Blob[];
    files.unshift(file);
    const binding = "PSTDIO_BUILD_EXTENSION_SOURCE_COMMIT";
    const prior = Object.getOwnPropertyDescriptor(globalThis, binding);
    Object.defineProperty(globalThis, binding, { configurable: true, value: ref });
    try {
      const service = createExtensionUpgradeService({
        extensionService: idleExtensionService,
        release: { source: "git", ref },
        workspaceService: emptyWorkspaceService,
      });
      expect(
        await service.canUpgrade({ ...installedSource, source_ref: namedSourceRef(previous, "pstdio-planner") }),
      ).toBe(true);
      expect(
        await service.canUpgrade({
          ...installedSource,
          version: "1.1.0-nightly.20261119040652",
          source_ref: namedSourceRef(previous, "pstdio-planner"),
        }),
      ).toBe(false);
    } finally {
      if (prior) Object.defineProperty(globalThis, binding, prior);
      else Reflect.deleteProperty(globalThis, binding);
      files.splice(files.indexOf(file), 1);
    }
  });

  test("compares the installed commit with a symbolic host release once", async () => {
    const releaseCommit = "b".repeat(40);
    const resolveReleaseCommit = mock(async () => releaseCommit);
    const service = createExtensionUpgradeService({
      extensionService: idleExtensionService,
      release: { source: "git", ref: "pstdio@0.27.0" },
      resolveReleaseCommit,
      workspaceService: emptyWorkspaceService,
    });
    const currentSource = {
      ...installedSource,
      source_ref: namedSourceRef(releaseCommit, installedSource.install_name),
    };

    expect(await service.canUpgrade(currentSource)).toBe(false);
    expect(await service.canUpgrade(currentSource)).toBe(false);
    expect(resolveReleaseCommit).toHaveBeenCalledTimes(1);
  });

  test("offers an upgrade when the installed commit is older than the host release", async () => {
    const service = createExtensionUpgradeService({
      extensionService: idleExtensionService,
      release: { source: "git", ref: "c".repeat(40) },
      workspaceService: emptyWorkspaceService,
    });

    expect(
      await service.canUpgrade({
        ...installedSource,
        source_ref: namedSourceRef("d".repeat(40), installedSource.install_name),
      }),
    ).toBe(true);
  });

  test("offers an upgrade for an incompatible marketplace source adopted without provenance", async () => {
    const service = createExtensionUpgradeService({
      extensionService: idleExtensionService,
      release: { source: "git", ref: "c".repeat(40) },
      workspaceService: emptyWorkspaceService,
    });

    // Discovery creates rows for extensions it finds on disk. Those rows carry no install
    // provenance, and the upgrade path is the only recovery for them after an API change.
    expect(
      await service.canUpgrade({
        ...installedSource,
        manifest_json: { name: "pstdio-planner", enginesPstdio: "^1.0.0" },
        source_ref: null,
      }),
    ).toBe(true);
  });

  test("leaves a healthy source without provenance under local control", async () => {
    const service = createExtensionUpgradeService({
      extensionService: idleExtensionService,
      release: { source: "git", ref: "c".repeat(40) },
      workspaceService: emptyWorkspaceService,
    });

    expect(
      await service.canUpgrade({
        ...installedSource,
        manifest_json: { name: "pstdio-planner", enginesPstdio: `^${EXTENSION_API_VERSION}` },
        source_ref: null,
      }),
    ).toBe(false);
  });

  test("does not offer an upgrade for an extension outside the marketplace", async () => {
    const service = createExtensionUpgradeService({
      extensionService: idleExtensionService,
      release: { source: "git", ref: "c".repeat(40) },
      workspaceService: emptyWorkspaceService,
    });

    expect(
      await service.canUpgrade({
        ...installedSource,
        install_name: "external-tool",
        manifest_json: { name: "external-tool", enginesPstdio: "^1.0.0" },
        source_ref: null,
      }),
    ).toBe(false);
  });
});

test("requires review when the project is using a separate local copy with the same ID", async () => {
  const installExtensionSource = mock(async () => installed as never);
  const service = createExtensionUpgradeService({
    extensionService: {
      ...idleExtensionService,
      getProjectExtensionInstance: async () =>
        ({
          instance: { ...instance, enabled: false },
          installedSource: {
            ...installedSource,
            source_ref: namedSourceRef("d".repeat(40), installedSource.install_name),
          },
        }) as never,
      listProjectExtensionInstances: async () =>
        [
          {
            instance: { ...instance, id: "local", enabled: true },
            installedSource: {
              ...installedSource,
              source_kind: "local_path",
              display_name: "Local Planner",
            },
          },
        ] as never,
    },
    installExtensionSource,
    release: { source: "git", ref: "pstdio@0.27.0" },
    resolveReleaseCommit: async () => "e".repeat(40),
    workspaceService: emptyWorkspaceService,
  });

  await expect(service.upgrade("project-1", "instance-1")).rejects.toThrow("Choose which version of Local Planner");
  expect(installExtensionSource).not.toHaveBeenCalled();
});

describe("catalog extension installation and upgrades", () => {
  test.each([
    "git",
    "local_path",
  ])("upgrades a catalog install recorded as %s using its original release", async (sourceKind) => {
    const installExtensionSource = mock(async () => installed as never);
    const registerInstalledSource = mock(async () => ({ ...installedSource, source_hash: "new-hash" }) as never);
    const service = createExtensionUpgradeService({
      extensionService: {
        ...idleExtensionService,
        getProjectExtensionInstance: async () =>
          ({
            instance,
            installedSource: {
              ...installedSource,
              source_kind: sourceKind,
              source_ref: namedSourceRef("d".repeat(40), installedSource.install_name),
            },
          }) as never,
        registerInstalledSource,
      },
      installExtensionSource,
      release: { source: "git", ref: "pstdio@0.27.0" },
      resolveReleaseCommit: async () => "e".repeat(40),
      workspaceService: emptyWorkspaceService,
    });

    const result = await service.upgrade("project-1", "instance-1");

    expect(installExtensionSource).toHaveBeenCalledWith(
      expect.objectContaining({
        force: true,
        upgradeBase: {
          path: installedSource.source_path,
          ref: namedSourceRef("d".repeat(40), installedSource.install_name),
        },
        installName: "pstdio-planner",
        hostReleaseRef: "pstdio@0.27.0",
        source: "pstdio-planner",
      }),
    );
    expect(registerInstalledSource).toHaveBeenCalledWith(
      expect.objectContaining({
        installName: "pstdio-planner",
        sourceHash: "new-hash",
        sourceKind: "git",
      }),
    );
    expect(result?.changed).toBe(true);
    expect(result?.instance.id).toBe(instance.id);
  });

  test("prepares one release-scoped preview for concurrent contribution reads", async () => {
    let finishInstall: ((value: typeof installed) => void) | undefined;
    const installExtensionSource = mock(
      () =>
        new Promise<typeof installed>((resolve) => {
          finishInstall = resolve;
        }),
    );
    const service = createExtensionUpgradeService({
      extensionService: idleExtensionService,
      installExtensionSource: installExtensionSource as never,
      release: { source: "git", ref: "pstdio@0.27.0" },
      workspaceService: emptyWorkspaceService,
    });

    const first = service.prepareMarketplaceExtensionSource("pstdio-planner");
    const second = service.prepareMarketplaceExtensionSource("pstdio-planner");
    await Bun.sleep(0);

    expect(installExtensionSource).toHaveBeenCalledTimes(1);
    expect(installExtensionSource).toHaveBeenCalledWith(
      expect.objectContaining({
        env: expect.objectContaining({
          PSTDIO_HOME: expect.stringContaining(join("cache", "extension-catalog", "https%3A%2F%2Fgithub.com")),
        }),
        force: true,
        installName: "pstdio-planner",
        hostReleaseRef: "pstdio@0.27.0",
        repoPath: expect.stringContaining(join("cache", "extension-catalog")),
        source: "pstdio-planner",
      }),
    );

    finishInstall?.(installed);
    expect(await first).toBe(installed);
    expect(await second).toBe(installed);
  });

  test("requires review before switching an active copy with no provenance", async () => {
    const installExtensionSource = mock(async () => installed as never);
    const registerInstalledSource = mock(async () => ({ ...installedSource, source_hash: "new-hash" }) as never);
    const service = createExtensionUpgradeService({
      extensionService: {
        ...idleExtensionService,
        getProjectExtensionInstance: async () =>
          ({
            instance,
            installedSource: {
              ...installedSource,
              manifest_json: { name: "pstdio-planner", enginesPstdio: "^1.0.0" },
              source_kind: "local_path",
              source_ref: null,
            },
          }) as never,
        registerInstalledSource,
      },
      installExtensionSource,
      release: { source: "git", ref: "pstdio@0.27.0" },
      workspaceService: emptyWorkspaceService,
    });

    await expectRejection(service.upgrade("project-1", "instance-1")).toThrow(
      "Choose which version of Project Planner",
    );
    expect(installExtensionSource).not.toHaveBeenCalled();
    expect(registerInstalledSource).not.toHaveBeenCalled();
  });

  test("refuses a Git extension that is not in the marketplace", async () => {
    const service = createExtensionUpgradeService({
      extensionService: {
        ...idleExtensionService,
        getProjectExtensionInstance: async () =>
          ({
            instance,
            installedSource: { ...installedSource, install_name: "extension-lab", source_ref: null },
          }) as never,
      },
      installExtensionSource: async () => {
        throw new Error("should not install");
      },
      release: { source: "git", ref: "pstdio@0.27.0" },
      workspaceService: emptyWorkspaceService,
    });

    await expectRejection(service.upgrade("project-1", "instance-1")).toBeInstanceOf(ExtensionUpgradeUnavailableError);
  });

  test("upgrades a source-ref extension without a catalog entry", async () => {
    const originUrl = "https://example.com/acme/extensions.git";
    const sourceRef = `${originUrl}@${"1".repeat(40)}#extensions/recipes`;
    const installExtensionSource = mock(async (input: { originSource?: { kind: string } }) => {
      expect(input.originSource?.kind).toBe("release");
      return installed as never;
    });
    const registerInstalledSource = mock(
      async () =>
        ({
          ...installedSource,
          install_name: "acme-recipes",
          source_ref: `${originUrl}@${"2".repeat(40)}#extensions/recipes`,
        }) as never,
    );
    const service = createExtensionUpgradeService({
      extensionService: {
        ...idleExtensionService,
        getProjectExtensionInstance: async () =>
          ({
            instance,
            installedSource: { ...installedSource, install_name: "acme-recipes", source_ref: sourceRef },
          }) as never,
        registerInstalledSource,
      },
      installExtensionSource: installExtensionSource as never,
      release: { source: "git", ref: "v2.0.0" },
      resolveReleaseCommit: async () => "2".repeat(40),
      workspaceService: emptyWorkspaceService,
    });

    const result = await service.upgrade("project-1", "instance-1");

    expect(installExtensionSource).toHaveBeenCalledWith(
      expect.objectContaining({ source: "acme-recipes", ref: "v2.0.0", force: true }),
    );
    expect(result?.changed).toBe(true);
  });

  test("offers catalog-managed upgrades from a third-party repository", async () => {
    const oldCommit = "1".repeat(40);
    const newCommit = "2".repeat(40);
    const originUrl = "https://example.com/acme/extensions.git";
    const resolveReleaseCommit = mock(async () => newCommit);
    const service = createExtensionUpgradeService({
      catalog: {
        version: 1,
        extensions: [
          ...packagedExtensionCatalog.extensions,
          {
            installName: "acme-recipes",
            displayName: "Recipes",
            description: "Recipe tools.",
            origin: { kind: "git", url: originUrl, path: "extensions/recipes", ref: "v2.0.0" },
            publisher: "acme",
            default: false,
          },
        ],
      },
      extensionService: idleExtensionService,
      release: null,
      workspaceService: emptyWorkspaceService,
      resolveReleaseCommit,
    });

    expect(
      await service.canUpgrade({
        install_name: "acme-recipes",
        source_ref: `${originUrl}@${oldCommit}#extensions/recipes`,
      }),
    ).toBe(true);
    expect(resolveReleaseCommit).toHaveBeenCalledWith(originUrl, "v2.0.0", "extensions/recipes");
  });
});

describe("catalog Git installs on a registry host", () => {
  const registryHost = (versions: string[]) => {
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch: () =>
        Response.json({
          versions: versions.map((version) => ({
            id: "pstdio.planner",
            version,
            enginesPstdio: `^${EXTENSION_API_VERSION}`,
            sha256: "0".repeat(64),
            withdrawn: false,
          })),
        }),
    });
    const service = createExtensionUpgradeService({
      extensionService: idleExtensionService,
      release: { source: "registry", ref: `psx:${server.url.origin}` },
      workspaceService: emptyWorkspaceService,
    });
    return { service, stop: () => server.stop(true) };
  };

  test("offers the newer registry release to an install from the catalog's Git source", async () => {
    const host = registryHost(["0.8.0", "0.8.1"]);
    try {
      expect(await host.service.canUpgrade({ ...installedSource, version: "0.8.0" })).toBe(true);
      expect(await host.service.canUpgrade({ ...installedSource, version: "0.8.1" })).toBe(false);
    } finally {
      host.stop();
    }
  });

  test("keeps an explicit Git install from another repository on its own source", async () => {
    const host = registryHost(["0.8.1"]);
    try {
      const source_ref = `https://example.com/fork@${"0".repeat(40)}#extensions/pstdio-planner`;
      expect(await host.service.canUpgrade({ ...installedSource, source_ref, version: "0.8.0" })).toBe(false);
    } finally {
      host.stop();
    }
  });
});
