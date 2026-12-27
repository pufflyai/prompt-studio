import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { legacyExtensionApi, recordsExtensionApi } from "pst-api-contracts/extension-host";
import { EXTENSION_API_VERSION } from "pst-api-contracts/extension-kernel";
import { getExtensionApiVersionError, readPackageManifest } from "./package-manifest";

const directories: string[] = [];

const readManifest = (declaration: string, options?: Parameters<typeof readPackageManifest>[1]) => {
  const directory = mkdtempSync(join(tmpdir(), "pstdio-api-versions-"));
  directories.push(directory);
  writeFileSync(join(directory, "extension.ts"), "export default {};\n");
  writeFileSync(
    join(directory, "package.json"),
    JSON.stringify({
      name: "compatible-extension",
      publisher: "test",
      version: "1.0.0",
      main: "./extension.ts",
      engines: { pstdio: declaration },
    }),
  );
  return readPackageManifest(directory, options);
};

const [hostMajor, hostMinor, hostPatch] = EXTENSION_API_VERSION.split(".").map(Number);
const nextPatch = `${hostMajor}.${hostMinor}.${(hostPatch ?? 0) + 1}`;
const nextBreakingLine = `${hostMajor}.${(hostMinor ?? 0) + 1}.0`;
const olderBreakingLine = "0.0.9";

const versionError = (declaration: string) => readManifest(declaration).diagnostics[0]?.message ?? "";

afterEach(() => {
  for (const directory of directories) rmSync(directory, { recursive: true, force: true });
  directories.length = 0;
});

describe("extension API version declarations", () => {
  test("both providers expose the current host API while only PGlite accepts older sources", () => {
    expect(readManifest("^0.6.6", { extensionApiMode: legacyExtensionApi }).manifest).not.toBeNull();
    expect(readManifest("^0.7.0", { extensionApiMode: legacyExtensionApi }).manifest).not.toBeNull();
    expect(readManifest("^0.6.6", { extensionApiMode: recordsExtensionApi }).manifest).toBeNull();
    expect(readManifest("^0.7.0", { extensionApiMode: recordsExtensionApi }).manifest).not.toBeNull();
  });
  test.each([
    `^${EXTENSION_API_VERSION}`,
    `^${olderBreakingLine} || ^${EXTENSION_API_VERSION}`,
  ])("loads an extension whose range includes this host: %s", (declaration) => {
    const result = readManifest(declaration);
    expect(result.manifest?.enginesPstdio).toBe(declaration);
    expect(result.diagnostics).toEqual([]);
  });

  test.each(["^0.6.0", "^0.6.6", "^0.5.0 || ^0.6.7"])("keeps a 0.6 manifest on the legacy API only: %s", (range) => {
    for (const apiProvider of ["host", "pst"] as const) {
      const result = readManifest(range, { apiProvider, extensionApiMode: legacyExtensionApi });
      expect(readManifest(range, { apiProvider, extensionApiMode: recordsExtensionApi }).manifest).toBeNull();
      expect(result.manifest?.enginesPstdio).toBe(range);
      expect(result.diagnostics).toEqual([]);
    }
  });

  test.each([
    "^0.5.0",
    "^0.6.8",
    `^0.6.2 || ^${nextPatch}`,
    "^0.6.6 || *",
  ])("does not bypass unsupported ranges: %s", (range) => {
    for (const extensionApiMode of [legacyExtensionApi, recordsExtensionApi]) {
      expect(readManifest(range, { extensionApiMode }).manifest).toBeNull();
    }
  });

  test("names this pst, not a host, when pst checks a source folder", () => {
    const message = readManifest(`^${nextPatch}`, { apiProvider: "pst" }).diagnostics[0]?.message ?? "";

    expect(message).toContain(`this pst provides ${EXTENSION_API_VERSION}`);
    expect(message).not.toContain("this host");
    expect(message).toContain("pst extensions check");
  });

  test("names the host when the host checks an extension", () => {
    expect(versionError(`^${nextPatch}`)).toContain(`this host provides ${EXTENSION_API_VERSION}`);
  });

  test("tells the user to update Prompt Studio when the extension needs a newer API", () => {
    const result = readManifest(`^${nextPatch}`);

    expect(result.manifest).toBeNull();
    expect(result.diagnostics.map((diagnostic) => diagnostic.code)).toEqual([
      "extension_manifest_unsupported_api_version",
    ]);
    expect(result.diagnostics[0]?.message).toContain(nextPatch);
    expect(result.diagnostics[0]?.message).toContain(EXTENSION_API_VERSION);
    expect(result.diagnostics[0]?.message).toContain("Update Prompt Studio");
  });

  test("treats a newer breaking line as needing a newer host", () => {
    expect(versionError(`^${nextBreakingLine}`)).toContain("Update Prompt Studio");
  });

  test("tells the owner of an extension on an older breaking line to fix its source", () => {
    const message = versionError(`^${olderBreakingLine}`);

    expect(message).toContain(`"^${EXTENSION_API_VERSION}"`);
    expect(message).toContain("engines.pstdio in its package.json");
    expect(message).not.toContain("Update Prompt Studio");
  });

  test("offers an upgrade for an older catalog extension", () => {
    const message = getExtensionApiVersionError("old-extension", `^${olderBreakingLine}`, { upgradable: true });

    expect(message).toContain("Upgrade the extension");
    expect(message).not.toContain("Update Prompt Studio");
  });

  test("offers an upgrade for a catalog extension that still declares alpha versions", () => {
    const message = getExtensionApiVersionError("pstdio-planner", "1.0.0-alpha.13 || 1.0.0-alpha.14", {
      upgradable: true,
    });

    expect(message).toContain("Upgrade the extension");
  });

  test.each([
    EXTENSION_API_VERSION,
    `~${EXTENSION_API_VERSION}`,
    `>=${EXTENSION_API_VERSION}`,
    "0.x",
    "*",
    "1.0.0-alpha.14",
    "1.0.0-alpha.12 || 1.0.0-alpha.13 || 1.0.0-alpha.14",
    `^${EXTENSION_API_VERSION} || *`,
    `^${EXTENSION_API_VERSION} ||`,
  ])("shows the accepted form for a declaration that is not caret terms: %s", (declaration) => {
    const result = readManifest(declaration);

    expect(result.manifest).toBeNull();
    expect(result.diagnostics.map((diagnostic) => diagnostic.code)).toEqual([
      "extension_manifest_unsupported_api_version",
    ]);
    expect(result.diagnostics[0]?.message).toContain(`"^${EXTENSION_API_VERSION}"`);
  });
});

test("each shipped extension is admitted by an explicit available provider mode", () => {
  const root = join(import.meta.dir, "../../../..");
  for (const folder of ["extensions", ".pstdio/extensions"]) {
    for (const entry of readdirSync(join(root, folder), { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const source = join(root, folder, entry.name);
      if (!existsSync(join(source, "package.json"))) continue;
      const results = [legacyExtensionApi, recordsExtensionApi].map((extensionApiMode) =>
        readPackageManifest(source, { extensionApiMode }),
      );
      expect(
        results.some((result) => result.manifest !== null && result.diagnostics.length === 0),
        source,
      ).toBe(true);
    }
  }
});
