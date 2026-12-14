import { describe, expect, mock, test } from "bun:test";
import { EXTENSION_API_VERSION } from "pstdio-api-contracts/extension-kernel";
import { registrySourceRef } from "pstdio-extensions/distribution";
import { packagedExtensionCatalog } from "../features/extensions/extension-catalog";
import { namedSourceRef } from "../features/extensions/install-extension-source";
import { expectRejection } from "../test-utils/expect-rejection";
import { parseExtensionSourceRef, resolveExtensionReleaseCommit } from "./extension-source-ref";
import { createExtensionUpgradeService, type ExtensionUpgradeServiceDeps } from "./extension-upgrade-service";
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
  installedSourceProjectIds: async () => [],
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

test("moves existing Cloud Control Git installs to the renamed source folder", async () => {
  const source = {
    ...installedSource,
    install_name: "cloud-control",
    extension_id: "pstdio.cloud-control",
    source_path: "/home/user/.pstdio/extensions/cloud-control",
    source_ref: `https://github.com/pufflyai/prompt-studio@${"0".repeat(40)}#extensions/cloud-workspaces`,
  };
  const installExtensionSource = mock(async () => installed as never);
  const service = createExtensionUpgradeService({
    extensionService: {
      ...idleExtensionService,
      getProjectExtensionInstance: async () => ({ instance, installedSource: source }) as never,
      registerInstalledSource: async () => source as never,
    },
    installExtensionSource,
    release: { source: "git", ref: "pstdio@0.52.0" },
    resolveReleaseCommit: async () => "f".repeat(40),
    workspaceService: emptyWorkspaceService,
  });

  await service.upgrade("project-1", instance.id);
  expect(installExtensionSource).toHaveBeenCalledWith(
    expect.objectContaining({
      installName: "cloud-control",
      installedSourcePath: source.source_path,
      expectedIdentity: "pstdio.cloud-control",
      upgradeBase: expect.objectContaining({ ref: source.source_ref }),
      originSource: expect.objectContaining({
        origin: expect.objectContaining({ path: "extensions/cloud-control" }),
      }),
    }),
  );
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
      install_name: "cloud-control",
      extension_id: "pstdio.cloud-control",
      source_ref: retired.source_ref.replace("#extensions/git-workspaces", "#extensions/cloud-control"),
    };
    expect(await service.canUpgrade(unlisted)).toBe(true);
  });

  test.each([
    ["cloud-workspaces", "pocketcoder.pocketcoder"],
    ["remote-workspaces", "pstdio.remote-workspaces"],
    ["remote-testing", "pocketcoder.remote-testing"],
    ["pstdio-reports", "pstdio.reports"],
  ])("the retired %s source does not offer a host upgrade", async (name, identity) => {
    const source = {
      ...installedSource,
      install_name: name,
      extension_id: identity,
      source_ref: `https://github.com/pufflyai/prompt-studio@${"0".repeat(40)}#extensions/${name}`,
    };
    const resolveReleaseCommit = mock(async () => "f".repeat(40));
    const service = createExtensionUpgradeService({
      extensionService: idleExtensionService,
      release: { source: "git", ref: "pstdio@0.52.0" },
      resolveReleaseCommit,
      workspaceService: emptyWorkspaceService,
    });
    expect(await service.canUpgrade(source)).toBe(false);
    expect(resolveReleaseCommit).not.toHaveBeenCalled();
    expect(
      await service.canUpgrade({
        ...source,
        source_ref: source.source_ref.replace(
          "https://github.com/pufflyai/prompt-studio",
          "https://github.com/example/extensions",
        ),
      }),
    ).toBe(true);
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
  const registryHost = (versions: string[], overrides: Partial<ExtensionUpgradeServiceDeps> = {}) => {
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch: (request) =>
        new URL(request.url).pathname === "/api/catalog"
          ? Response.json({
              items: [{ id: "pstdio.planner", displayName: "Planner", description: "" }],
              nextCursor: null,
            })
          : Response.json({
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
      ...overrides,
    });
    return { service, origin: server.url.origin, stop: () => server.stop(true) };
  };

  test.each([
    "planner",
    "pstdio.planner",
  ])("keeps explicit branch installation for %s after registry discovery", async (name) => {
    const install = mock(async (_input: unknown) => installed);
    const host = registryHost(["0.8.1"], {
      installExtensionSource: install as never,
      workspaceService: { getDefault: async () => ({ root_path: "/project", execution_kind: "local" }) },
    });
    try {
      expect((await host.service.getCatalog()).extensions[0]?.origin.kind).toBe("registry");
      await host.service.installSource("project-1", {
        source: { kind: "catalog", name, ref: "development/explicit" },
        installName: "my-planner",
      });
      const original = packagedExtensionCatalog.extensions.find((entry) => entry.extensionId === "pstdio.planner")!;
      expect(install).toHaveBeenCalledWith(
        expect.objectContaining({
          source: name,
          installName: "my-planner",
          ref: "development/explicit",
          originSource: { kind: "git", origin: original.origin },
          retainBackup: true,
        }),
      );
      expect(install.mock.calls[0]?.[0]).not.toHaveProperty("registrySource");
    } finally {
      host.stop();
    }
  });

  test("ordinary installation still selects the discovered registry", async () => {
    const install = mock(async (_input: unknown) => installed);
    const host = registryHost(["0.8.1"], {
      installExtensionSource: install as never,
      workspaceService: { getDefault: async () => ({ root_path: "/project", execution_kind: "local" }) },
    });
    try {
      await host.service.getCatalog();
      await host.service.installSource("project-1", { source: { kind: "catalog", name: "planner" } });
      expect(install).toHaveBeenCalledWith(
        expect.objectContaining({
          source: "pstdio.planner",
          registrySource: { url: host.origin, id: "pstdio.planner" },
        }),
      );
      expect(install.mock.calls[0]?.[0]).not.toHaveProperty("originSource");
    } finally {
      host.stop();
    }
  });

  test("a registry-only entry cannot invent a Git development source", async () => {
    const install = mock(async (_input: unknown) => installed);
    const host = registryHost(["0.8.1"], {
      catalog: {
        version: 1,
        extensions: [
          {
            installName: "alice.notes",
            extensionId: "alice.notes",
            displayName: "Notes",
            description: "",
            default: false,
            origin: {
              kind: "registry",
              url: "https://registry.example",
              path: "alice.notes",
              ref: "psx:https://registry.example",
            },
          },
        ],
      },
      installExtensionSource: install as never,
      workspaceService: { getDefault: async () => ({ root_path: "/project", execution_kind: "local" }) },
    });
    try {
      await expect(
        host.service.installSource("project-1", {
          source: { kind: "catalog", name: "alice.notes", ref: "development" },
        }),
      ).rejects.toThrow("cannot select a Git branch");
      expect(install).not.toHaveBeenCalled();
    } finally {
      host.stop();
    }
  });

  test.each([
    "git",
    "local_path",
  ])("upgrades a managed %s install after successful registry discovery", async (kind) => {
    const current = { ...installedSource, source_kind: kind, version: "0.8.0" };
    let origin = "";
    const sourceRef = () => registrySourceRef({ registry: origin, id: current.extension_id, version: "0.8.1" });
    const install = mock(async () => ({
      ...installed,
      metadata: { ...installed.metadata, version: "0.8.1" },
      source: { kind: "local" as const, path: installed.targetPath, ref: sourceRef() },
    }));
    const register = mock(
      async () =>
        ({
          ...current,
          source_hash: installed.sourceHash,
          source_kind: "registry",
          source_ref: sourceRef(),
        }) as never,
    );
    const host = registryHost(["0.8.1"], {
      extensionService: {
        ...idleExtensionService,
        getProjectExtensionInstance: async () => ({ instance, installedSource: current }) as never,
        registerInstalledSource: register,
      },
      installExtensionSource: install as never,
    });
    origin = host.origin;
    try {
      expect((await host.service.getCatalog()).extensions).toContainEqual(
        expect.objectContaining({
          extensionId: current.extension_id,
          origin: expect.objectContaining({ kind: "registry" }),
        }),
      );
      expect(await host.service.upgrade("project-1", instance.id)).toMatchObject({ changed: true, instance });
      expect(install).toHaveBeenCalledWith(
        expect.objectContaining({
          source: current.extension_id,
          registrySource: expect.objectContaining({ url: origin, id: current.extension_id }),
          installedSourcePath: current.source_path,
          upgradeBase: { path: current.source_path, ref: current.source_ref },
          retainBackup: true,
        }),
      );
      expect(register).toHaveBeenCalledWith(
        expect.objectContaining({
          sourceKind: "registry",
          sourceRef: sourceRef(),
          sourcePath: installed.targetPath,
          version: "0.8.1",
        }),
      );
    } finally {
      host.stop();
    }
  });

  test("offers the newer registry release to an install from the catalog's Git source", async () => {
    const host = registryHost(["0.8.0", "0.8.1"]);
    try {
      expect(await host.service.canUpgrade({ ...installedSource, version: "0.8.0" })).toBe(true);
      expect(await host.service.canUpgrade({ ...installedSource, version: "0.8.1" })).toBe(false);
    } finally {
      host.stop();
    }
  });

  test.each([
    `https://example.com/fork@${"0".repeat(40)}#extensions/pstdio-planner`,
    namedSourceRef("0".repeat(40), "pstdio-planner").replace("#extensions/pstdio-planner", "#private/planner"),
    null,
  ])("retains review for a private local copy after registry discovery (%s)", async (source_ref) => {
    const install = mock(async () => installed as never);
    const host = registryHost(["0.8.1"], {
      extensionService: {
        ...idleExtensionService,
        getProjectExtensionInstance: async () =>
          ({
            instance,
            installedSource: { ...installedSource, source_kind: "local_path", source_ref, version: "0.8.0" },
          }) as never,
      },
      installExtensionSource: install,
    });
    try {
      await expect(host.service.upgrade("project-1", instance.id)).rejects.toThrow("Choose which version");
      expect(install).not.toHaveBeenCalled();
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

test("full-ID installation preserves an operator's pinned Git origin", async () => {
  const previous = process.env.PSTDIO_SIGNED_EXTENSION_CATALOG;
  process.env.PSTDIO_SIGNED_EXTENSION_CATALOG = "https://operator.example/catalog";
  const origin = {
    kind: "git" as const,
    url: "https://operator.example/tools",
    path: "plugins/notes",
    ref: "a".repeat(40),
  };
  const install = mock(async (_input: unknown) => installed);
  const service = createExtensionUpgradeService({
    catalog: {
      version: 1,
      extensions: [
        {
          installName: "alice.notes",
          extensionId: "alice.notes",
          displayName: "Notes",
          description: "",
          default: false,
          origin,
        },
      ],
    },
    extensionService: idleExtensionService,
    release: { source: "registry", ref: "psx:https://host.example" },
    workspaceService: { getDefault: async () => ({ execution_kind: "local", root_path: "/project" }) as never },
    installExtensionSource: install as never,
  });
  try {
    await service.installSource("project", { source: { kind: "catalog", name: "alice.notes" } });
    expect(install).toHaveBeenCalledWith(
      expect.objectContaining({ originSource: { kind: "release", origin }, ref: origin.ref }),
    );
    expect(install.mock.calls[0]?.[0]).not.toHaveProperty("registrySource");
    await service.installSource("project", { source: { kind: "catalog", name: "alice.notes", ref: "development" } });
    expect(install).toHaveBeenLastCalledWith(
      expect.objectContaining({ originSource: { kind: "git", origin }, ref: "development" }),
    );
    expect(install.mock.calls[1]?.[0]).not.toHaveProperty("registrySource");
  } finally {
    if (previous === undefined) delete process.env.PSTDIO_SIGNED_EXTENSION_CATALOG;
    else process.env.PSTDIO_SIGNED_EXTENSION_CATALOG = previous;
  }
});
