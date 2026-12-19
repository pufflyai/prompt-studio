import { describe, expect, mock, test } from "bun:test";
import { legacyExtensionApi } from "pstdio-api-contracts/extension-host";
import { registrySourceRef } from "pstdio-extensions/distribution";
import { parseExtensionSourceRef } from "./extension-source-ref";
import { createExtensionUpgradeService, type ExtensionUpgradeServiceDeps } from "./extension-upgrade-service";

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
  source_ref: `https://github.com/pufflyai/prompt-studio@${"0".repeat(40)}#extensions/pstdio-planner`,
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
    ref: `https://github.com/pufflyai/prompt-studio@${"b".repeat(40)}#extensions/pstdio-planner`,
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
            source_ref: installedSource.source_ref,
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
    workspaceService: emptyWorkspaceService,
  });

  await expect(service.upgrade("project-1", "instance-1")).rejects.toThrow("Choose which version of Local Planner");
  expect(installExtensionSource).not.toHaveBeenCalled();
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
                enginesPstdio: `^${legacyExtensionApi.apiVersion}`,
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

  test("upgrades a matching PSX source after successful registry discovery", async () => {
    const current = { ...installedSource, source_kind: "registry", version: "0.8.0" };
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
    current.source_ref = registrySourceRef({ registry: origin, id: current.extension_id, version: current.version });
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

  test("pins historical Git installs even when PSX offers a newer version", async () => {
    const host = registryHost(["0.8.0", "0.8.1"]);
    try {
      expect(await host.service.canUpgrade({ ...installedSource, version: "0.8.0" })).toBe(false);
      expect(await host.service.canUpgrade({ ...installedSource, version: "0.8.1" })).toBe(false);
    } finally {
      host.stop();
    }
  });

  test.each([
    `https://example.com/fork@${"0".repeat(40)}#extensions/pstdio-planner`,
    `https://github.com/pufflyai/prompt-studio@${"0".repeat(40)}#extensions/pstdio-planner`.replace(
      "#extensions/pstdio-planner",
      "#private/planner",
    ),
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

test.each([
  "PSTDIO_EXTENSION_CATALOG",
  "PSTDIO_SIGNED_EXTENSION_CATALOG",
  "PSTDIO_EXTENSION_CATALOG_TRUST_FILE",
])("blocks PSX discovery under %s", async (key) => {
  const previous = process.env[key];
  process.env[key] = "private";
  try {
    const service = createExtensionUpgradeService({
      extensionService: idleExtensionService,
      workspaceService: { getDefault: async () => ({ root_path: null }) },
      release: { source: "registry", ref: "psx:https://registry.example" },
    });
    await expect(service.getCatalog()).rejects.toThrow(key);
    await expect(
      service.installSource("project", { source: { kind: "catalog", name: "pstdio.planner" } }),
    ).rejects.toThrow(key);
  } finally {
    if (previous === undefined) delete process.env[key];
    else process.env[key] = previous;
  }
});
