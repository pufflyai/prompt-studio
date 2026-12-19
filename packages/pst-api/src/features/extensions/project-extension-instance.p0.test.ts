import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { legacyExtensionApi } from "pstdio-api-contracts/extension-host";
import { toProjectExtensionInstance as projectInstance } from "./project-extension-instance";

const toProjectExtensionInstance = (
  instance: Parameters<typeof projectInstance>[0],
  source: Parameters<typeof projectInstance>[1],
  diskSourceHash?: string | null,
  options: Omit<Parameters<typeof projectInstance>[3], "extensionApiMode"> = {},
) => projectInstance(instance, source, diskSourceHash, { ...options, extensionApiMode: legacyExtensionApi });

const instance = {
  id: "instance-1",
  scope_id: "project-1",
  display_name_override: null,
  enabled: true,
  config_json: {},
};

const installedSource = {
  id: "installed-1",
  install_name: "extension-lab",
  extension_id: "pstdio.extension-lab",
  display_name: "Extension Lab",
  source_path: "/home/user/.pstdio/extensions/extension-lab",
  source_kind: "git",
  version: "0.7.2",
  manifest_json: {
    name: "extension-lab",
    enginesPstdio: `^${legacyExtensionApi.apiVersion}`,
  },
  source_hash: "hash-1",
  status: "loaded" as const,
  last_loaded_at: "2026-08-20T03:00:19.000Z",
  last_error_json: null,
};

describe("toProjectExtensionInstance", () => {
  test("invalid stored declarations do not advertise environment access", () => {
    const result = toProjectExtensionInstance(instance, {
      ...installedSource,
      manifest_json: { pstdio: { processEnvironment: ["API_KEY", "API_KEY"] } },
    });
    expect(result.processEnvironment ?? []).toEqual([]);
  });

  test("displays the effective membership and description of an older installed host pack", () => {
    const manifest = {
      description: "Includes a retired tool",
      extensionPack: ["pstdio.pstdio-reports", "pstdio.notes"],
    };
    const result = toProjectExtensionInstance(instance, {
      ...installedSource,
      extension_id: "pstdio.planning",
      manifest_json: manifest,
    });
    expect(result.extensionPack).toEqual(["pstdio.notes"]);
    expect(result.description).toBe(manifest.description);
    expect(manifest.extensionPack).toHaveLength(2);
  });

  test("reports each publisher by the same source and scope rules", () => {
    const previousHome = process.env.PSTDIO_HOME;
    process.env.PSTDIO_HOME = "/home/user/.pstdio";
    try {
      for (const scope of ["repo", "global"] as const) {
        const sourcePath = scope === "repo" ? "/repo/.pstdio/extensions/tool" : "/home/user/.pstdio/extensions/tool";
        for (const [extensionId, sourceKind, author] of [
          ["pstdio.planner", "local_path", { kind: "self" }],
          ["pstdio.my-tool", "local_path", { kind: "self" }],
          ["acme.imported", "git", { kind: "publisher", publisher: "acme" }],
        ] as const) {
          expect(
            toProjectExtensionInstance(instance, {
              ...installedSource,
              source_path: sourcePath,
              extension_id: extensionId,
              source_kind: sourceKind,
            }),
          ).toMatchObject({ scope, author });
        }
      }
    } finally {
      if (previousHome === undefined) delete process.env.PSTDIO_HOME;
      else process.env.PSTDIO_HOME = previousHome;
    }
  });
  test("public package availability is independent of local maintenance and installation scope", () => {
    const publicLocal = toProjectExtensionInstance(instance, {
      ...installedSource,
      extension_id: "pstdio.planner",
      source_kind: "local_path",
    });
    expect(publicLocal).toMatchObject({ ownership: "mine", visibility: "unknown" });
    for (const publisher of ["pstdio", "example"]) {
      expect(
        toProjectExtensionInstance(instance, {
          ...installedSource,
          extension_id: `${publisher}.tool`,
          source_kind: "registry",
          source_ref: `psx:${JSON.stringify({ registry: "https://registry.example", id: `${publisher}.tool`, version: "1.0.0" })}`,
        }),
      ).toMatchObject({ visibility: "public", author: { kind: "publisher", publisher } });
    }
    const imported = toProjectExtensionInstance(instance, {
      ...installedSource,
      extension_id: "example.imported",
      source_kind: "git",
      source_path: "/repo/.pstdio/extensions/imported",
    });
    expect(imported).toMatchObject({ ownership: "unknown", visibility: "unknown" });
    const personal = toProjectExtensionInstance(instance, {
      ...installedSource,
      extension_id: "example.personal",
      source_kind: "local_path",
    });
    expect(personal).toMatchObject({ ownership: "mine", visibility: "unknown" });
  });
  test("publishes installed SVG icon bytes and falls back when an asset disappears", () => {
    const root = mkdtempSync(join(tmpdir(), "instance-icon-"));
    try {
      mkdirSync(join(root, "assets"));
      writeFileSync(join(root, "assets/logo.svg"), "<svg/>");
      const source = {
        ...installedSource,
        source_path: root,
        manifest_json: { ...installedSource.manifest_json, icon: "./assets/logo.svg" },
      };
      expect(toProjectExtensionInstance(instance, source).icon).toBe("data:image/svg+xml;base64,PHN2Zy8+");
      rmSync(join(root, "assets/logo.svg"));
      expect(toProjectExtensionInstance(instance, source).icon).toBeUndefined();
    } finally {
      rmSync(root, { force: true, recursive: true });
    }
  });
  test("includes the installed manifest icon in the Extensions response", () => {
    const result = toProjectExtensionInstance(instance, {
      ...installedSource,
      manifest_json: { ...installedSource.manifest_json, icon: "FlaskConical" },
    });
    expect(result).toMatchObject({ extensionId: "pstdio.extension-lab", icon: "FlaskConical" });
  });

  test("uses the upgrade eligibility supplied by the upgrade service", () => {
    const result = toProjectExtensionInstance(instance, installedSource, "hash-1", {
      canUpgrade: true,
    });

    expect(result.canUpgrade).toBe(true);
    expect(result.status).toBe("loaded");
  });

  test("reports an incompatible adopted API version as the primary extension error", () => {
    const result = toProjectExtensionInstance(
      instance,
      {
        ...installedSource,
        manifest_json: {
          name: "extension-lab",
          enginesPstdio: "^0.0.9",
        },
      },
      "hash-1",
      { canUpgrade: true },
    );

    expect(result.status).toBe("error");
    expect(result.lastError).toMatchObject({
      code: "extension_manifest_unsupported_api_version",
    });
    expect(result.lastError?.message).toContain("^0.0.9");
    expect(result.lastError?.message).toContain(legacyExtensionApi.apiVersion);
  });

  test("tells the owner of an incompatible local source to fix engines.pstdio", () => {
    const result = toProjectExtensionInstance(
      instance,
      { ...installedSource, manifest_json: { name: "extension-lab", enginesPstdio: "^0.0.9" } },
      "hash-1",
      { canUpgrade: false },
    );

    expect(result.lastError?.message).toContain(`"^${legacyExtensionApi.apiVersion}" to engines.pstdio`);
    expect(result.lastError?.message).not.toContain("Upgrade");
  });

  test("tells the user to upgrade an incompatible catalog extension", () => {
    const result = toProjectExtensionInstance(
      instance,
      { ...installedSource, manifest_json: { name: "extension-lab", enginesPstdio: "^0.0.9" } },
      "hash-1",
      { canUpgrade: true },
    );

    expect(result.lastError?.message).toContain("Upgrade");
    expect(result.lastError?.message).not.toContain("engines.pstdio");
  });

  test("does not offer an upgrade when the upgrade service refuses it", () => {
    const result = toProjectExtensionInstance(instance, { ...installedSource, source_kind: "local_path" }, "hash-1", {
      canUpgrade: false,
    });

    expect(result.canUpgrade).toBe(false);
  });

  test("reports scope from where the source is installed", () => {
    const previousHome = process.env.PSTDIO_HOME;
    process.env.PSTDIO_HOME = "/home/user/.pstdio";

    try {
      const global = toProjectExtensionInstance(instance, installedSource);
      expect(global.scope).toBe("global");

      const repo = toProjectExtensionInstance(instance, {
        ...installedSource,
        source_path: "/home/user/projects/my-repo/.pstdio/extensions/extension-lab",
      });
      expect(repo.scope).toBe("repo");
    } finally {
      if (previousHome === undefined) delete process.env.PSTDIO_HOME;
      else process.env.PSTDIO_HOME = previousHome;
    }
  });
});

test("the project change time stays independent of global source loads", () => {
  const updated_at = "2026-12-18T00:00:00.000Z";
  const created_at = "2026-12-10T00:00:00.000Z";
  const result = toProjectExtensionInstance({ ...instance, updated_at, created_at }, installedSource);
  expect(result.instanceCreatedAt).toBe(created_at);
  expect(result.instanceUpdatedAt).toBe(updated_at);
});
