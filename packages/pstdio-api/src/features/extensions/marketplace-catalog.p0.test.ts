import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { canonicalExtensionId } from "pstdio-api-contracts/extension-host";
import catalogData from "../../../files/extension-catalog.json";
import { expectRejection } from "../../test-utils/expect-rejection";
import { loadExtensionCatalog, packagedExtensionCatalog, parseExtensionCatalog } from "./extension-catalog";

const entry = (installName: string) => ({
  installName,
  displayName: installName,
  description: `${installName} description`,
  origin: {
    kind: "git" as const,
    url: `https://example.com/${installName}.git`,
    path: `extensions/${installName}`,
    ref: "v1.0.0",
  },
  publisher: "example",
  default: false,
});

describe("extension catalog", () => {
  test("identifies every downloadable extension with its manifest ID, icon and pack members", () => {
    for (const extension of catalogData.extensions) {
      const manifest = JSON.parse(
        readFileSync(join(import.meta.dir, "../../../../..", extension.origin.path, "package.json"), "utf8"),
      );
      expect(extension.extensionId).toBe(canonicalExtensionId(`${manifest.publisher}.${manifest.name}`));
      expect(typeof extension.icon).toBe("string");
      expect(extension.icon).toBe(manifest.icon);
      expect(extension.extensionPack).toEqual(manifest.extensionPack);
    }
  });

  test("keeps Artifacts and Skill Browser optional for Coding", () => {
    const coding = catalogData.extensions.find(({ extensionId }) => extensionId === "pstdio.code");
    expect(coding?.extensionPack).toEqual([
      "pstdio.workspaces",
      "pstdio.pstdio-terminal",
      "pstdio.planner",
      "pstdio.reports",
      "pstdio.base-themes",
    ]);
  });

  test("rejects duplicate install names", () => {
    expect(() =>
      parseExtensionCatalog({
        version: 1,
        extensions: [entry("recipes"), entry("recipes")],
      }),
    ).toThrow("Duplicate extension catalog install name: recipes");
  });

  test("loads a local operator catalog", async () => {
    const root = mkdtempSync(join(tmpdir(), "pstdio-extension-catalog-"));
    const path = join(root, "catalog.json");
    writeFileSync(path, JSON.stringify({ version: 1, extensions: [entry("recipes")] }));

    try {
      const catalog = await loadExtensionCatalog({
        env: { PSTDIO_EXTENSION_CATALOG: path },
        pstdioHome: join(root, "home"),
      });

      expect(catalog.extensions.map(({ installName }) => installName)).toEqual(["recipes"]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("uses the cached remote catalog when the network is unavailable", async () => {
    const root = mkdtempSync(join(tmpdir(), "pstdio-extension-catalog-"));
    const pstdioHome = join(root, "home");
    const url = "https://catalog.example/extensions.json";

    try {
      await loadExtensionCatalog({
        env: { PSTDIO_EXTENSION_CATALOG: url },
        fetch: async () => new Response(JSON.stringify({ version: 1, extensions: [entry("cached")] })),
        pstdioHome,
      });
      const catalog = await loadExtensionCatalog({
        env: { PSTDIO_EXTENSION_CATALOG: url },
        fetch: async () => {
          throw new Error("offline");
        },
        pstdioHome,
      });

      expect(catalog.extensions[0]?.installName).toBe("cached");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("does not reuse a cached catalog from another URL", async () => {
    const root = mkdtempSync(join(tmpdir(), "pstdio-extension-catalog-"));
    const pstdioHome = join(root, "home");
    try {
      await loadExtensionCatalog({
        env: { PSTDIO_EXTENSION_CATALOG: "https://first.example/extensions.json" },
        fetch: async () => new Response(JSON.stringify({ version: 1, extensions: [entry("first")] })),
        pstdioHome,
      });

      await expectRejection(
        loadExtensionCatalog({
          env: { PSTDIO_EXTENSION_CATALOG: "https://second.example/extensions.json" },
          fetch: async () => {
            throw new Error("second offline");
          },
          pstdioHome,
        }),
      ).toThrow("second offline");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("ships onboarding and platform defaults so projects choose their own harnesses", () => {
    const defaults = packagedExtensionCatalog.extensions
      .filter((catalogEntry) => catalogEntry.default)
      .map((catalogEntry) => catalogEntry.installName);

    expect(defaults).toEqual(["home", "session-browser", "onboarding", "skills"]);
  });
});
