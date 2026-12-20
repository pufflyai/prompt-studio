import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXTENSION_API_VERSION } from "pst-api-contracts/extension-kernel";
import { readPackageManifest, readPackageManifestMetadata } from "./package-manifest";

const tempDirs: string[] = [];

const createPackage = (manifest: Record<string, unknown>) => {
  const dir = mkdtempSync(join(tmpdir(), "pstdio-manifest-"));
  tempDirs.push(dir);
  writeFileSync(join(dir, "extension.ts"), "export default {};\n");
  writeFileSync(join(dir, "package.json"), JSON.stringify(manifest));
  return dir;
};

afterEach(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
  tempDirs.length = 0;
});

describe("readPackageManifest", () => {
  test.each(["./missing.svg", "./extension.png"])("warns and loads when optional icon %s is invalid", (icon) => {
    const dir = createPackage({
      name: "reports",
      version: "1.0.0",
      publisher: "acme",
      main: "./extension.ts",
      engines: { pstdio: `^${EXTENSION_API_VERSION}` },
      icon,
    });
    const result = readPackageManifest(dir);
    expect(result.manifest?.id).toBe("acme.reports");
    expect(result.manifest?.icon).toBeUndefined();
    expect(result.entryPath).toBe(join(dir, "extension.ts"));
    expect(result.diagnostics).toEqual([
      expect.objectContaining({ severity: "warning", message: expect.stringContaining("icon is unavailable") }),
    ]);
  });

  test("keeps an extension's icon beside its stable identity", () => {
    const dir = createPackage({
      name: "reports",
      version: "1.0.0",
      publisher: "acme",
      main: "./extension.ts",
      engines: { pstdio: `^${EXTENSION_API_VERSION}` },
      icon: "FileChartColumn",
    });
    expect(readPackageManifest(dir).manifest).toMatchObject({
      id: "acme.reports",
      icon: "FileChartColumn",
    });
  });

  test("reads pstdio scope when declared", () => {
    const dir = createPackage({
      name: "repo-extension",
      version: "1.0.0",
      publisher: "pstdio",
      main: "./extension.ts",
      engines: { pstdio: `^${EXTENSION_API_VERSION}` },
      pstdio: { scope: "repo" },
    });

    const result = readPackageManifest(dir);

    expect(result.manifest?.pstdio?.scope).toBe("repo");
    expect(result.diagnostics).toEqual([]);
  });

  test.each(["../runner", "runner --flag"])("rejects an invalid runtime CLI name %s", (runtimeCli) => {
    const dir = createPackage({
      name: "example-harness",
      version: "1.0.0",
      publisher: "example",
      main: "./extension.ts",
      engines: { pstdio: `^${EXTENSION_API_VERSION}` },
      pstdio: { runtimeCli },
    });

    expect(readPackageManifest(dir).manifest).toBeNull();
  });

  test("reads repo file tracking when declared", () => {
    const dir = createPackage({
      name: "repo-extension",
      version: "1.0.0",
      publisher: "pstdio",
      main: "./extension.ts",
      engines: { pstdio: `^${EXTENSION_API_VERSION}` },
      pstdio: { projectFiles: { tracked: true } },
    });

    const result = readPackageManifest(dir);

    expect(result.manifest?.pstdio?.projectFiles).toEqual({ tracked: true });
    expect(result.diagnostics).toEqual([]);
  });

  test("rejects invalid repo file tracking declarations", () => {
    const dir = createPackage({
      name: "repo-extension",
      version: "1.0.0",
      publisher: "pstdio",
      main: "./extension.ts",
      engines: { pstdio: `^${EXTENSION_API_VERSION}` },
      pstdio: { projectFiles: { tracked: "sometimes" } },
    });

    const result = readPackageManifest(dir);

    expect(result.manifest).toBeNull();
    expect(result.diagnostics.map((diagnostic) => diagnostic.message)).toContain(
      "pstdio.projectFiles.tracked must be a boolean",
    );
  });

  test("allows package manifests without pstdio scope", () => {
    const dir = createPackage({
      name: "user-extension",
      version: "1.0.0",
      publisher: "pstdio",
      main: "./extension.ts",
      engines: { pstdio: `^${EXTENSION_API_VERSION}` },
    });

    const result = readPackageManifest(dir);

    expect(result.manifest?.pstdio).toBeUndefined();
    expect(result.diagnostics).toEqual([]);
  });

  test("rejects invalid pstdio scope declarations", () => {
    const dir = createPackage({
      name: "bad-scope",
      version: "1.0.0",
      publisher: "pstdio",
      main: "./extension.ts",
      engines: { pstdio: `^${EXTENSION_API_VERSION}` },
      pstdio: { scope: "workspace" },
    });

    const result = readPackageManifest(dir);

    expect(result.manifest).toBeNull();
    expect(result.diagnostics.map((diagnostic) => diagnostic.message)).toContain(
      'pstdio.scope "workspace" must be "user" or "repo"',
    );
  });

  test("reads the host environment names an extension requests for its children", () => {
    const dir = createPackage({
      name: "agent",
      version: "1.0.0",
      publisher: "acme",
      main: "./extension.ts",
      engines: { pstdio: `^${EXTENSION_API_VERSION}` },
      pstdio: { processEnvironment: ["ANTHROPIC_API_KEY", "GH_TOKEN"] },
    });

    const result = readPackageManifest(dir);

    expect(result.manifest?.pstdio?.processEnvironment).toEqual(["ANTHROPIC_API_KEY", "GH_TOKEN"]);
    expect(result.diagnostics).toEqual([]);
  });

  test.each([
    [["OPENAI_*"], "exact variable name"],
    [["GH_TOKEN", "GH_TOKEN"], "more than once"],
    [["PSTDIO_API_TOKEN"], "reserved"],
    [["pstdio_home"], "reserved"],
    [["NPM_TOKEN"], "reserved"],
    [["NODE_AUTH_TOKEN"], "reserved"],
    [["npm_config_userconfig"], "reserved"],
    ["GH_TOKEN", "array"],
    [[""], "exact variable name"],
  ])("rejects process environment declaration %j", (processEnvironment, message) => {
    const dir = createPackage({
      name: "agent",
      version: "1.0.0",
      publisher: "acme",
      main: "./extension.ts",
      engines: { pstdio: `^${EXTENSION_API_VERSION}` },
      pstdio: { processEnvironment },
    });

    const result = readPackageManifest(dir);

    expect(result.manifest).toBeNull();
    expect(result.diagnostics.map((diagnostic) => diagnostic.message).join("\n")).toContain(message);
  });

  test("rejects non-object pstdio declarations", () => {
    const dir = createPackage({
      name: "bad-pstdio",
      version: "1.0.0",
      publisher: "pstdio",
      main: "./extension.ts",
      engines: { pstdio: `^${EXTENSION_API_VERSION}` },
      pstdio: "repo",
    });

    const result = readPackageManifest(dir);

    expect(result.manifest).toBeNull();
    expect(result.diagnostics.map((diagnostic) => diagnostic.message)).toContain("pstdio must be an object");
  });
});

describe("readPackageManifest validation", () => {
  test("reports each missing required field", () => {
    const dir = createPackage({ name: "broken", version: "1.0.0" });

    const result = readPackageManifest(dir);

    expect(result.manifest).toBeNull();
    expect(result.diagnostics.map((diagnostic) => diagnostic.message)).toEqual([
      'package.json is missing required field "publisher"',
      'package.json is missing required field "main"',
      'package.json is missing required field "engines.pstdio"',
    ]);
  });

  test("reads metadata for an extension built for a different API version without loading it", () => {
    const dir = createPackage({
      name: "old-extension",
      version: "0.10.0",
      publisher: "pstdio",
      main: "./extension.ts",
      engines: { pstdio: "^0.0.9" },
    });

    const result = readPackageManifestMetadata(dir);

    expect(result.manifest).toMatchObject({
      enginesPstdio: "^0.0.9",
      name: "old-extension",
      version: "0.10.0",
    });
    expect(result.entryPath).toBe(join(dir, "extension.ts"));
    expect(result.diagnostics).toEqual([]);
  });

  test("rejects missing main targets", () => {
    const dir = createPackage({
      name: "missing-main",
      version: "1.0.0",
      publisher: "pstdio",
      main: "./missing.ts",
      engines: { pstdio: `^${EXTENSION_API_VERSION}` },
    });

    const result = readPackageManifest(dir);

    expect(result.manifest).toBeNull();
    expect(result.diagnostics.map((diagnostic) => diagnostic.code)).toContain("extension_entry_not_found");
  });

  test("rejects directory main targets", () => {
    const dir = createPackage({
      name: "directory-main",
      version: "1.0.0",
      publisher: "pstdio",
      main: "./src",
      engines: { pstdio: `^${EXTENSION_API_VERSION}` },
    });
    mkdirSync(join(dir, "src"));

    const result = readPackageManifest(dir);

    expect(result.manifest).toBeNull();
    expect(result.diagnostics.map((diagnostic) => diagnostic.message)).toContain('main "./src" must point to a file');
  });

  test("rejects absolute main paths", () => {
    const absoluteMain = join(tmpdir(), "outside-extension.ts");
    const dir = createPackage({
      name: "absolute-main",
      version: "1.0.0",
      publisher: "pstdio",
      main: absoluteMain,
      engines: { pstdio: `^${EXTENSION_API_VERSION}` },
    });

    const result = readPackageManifest(dir);

    expect(result.manifest).toBeNull();
    expect(result.diagnostics.map((diagnostic) => diagnostic.message)).toContain(
      `main "${absoluteMain}" must be a relative path`,
    );
  });

  test("rejects parent-relative main paths", () => {
    const dir = createPackage({
      name: "parent-main",
      version: "1.0.0",
      publisher: "pstdio",
      main: "../outside.ts",
      engines: { pstdio: `^${EXTENSION_API_VERSION}` },
    });
    writeFileSync(join(dir, "..", "outside.ts"), "export default {};\n");

    const result = readPackageManifest(dir);

    expect(result.manifest).toBeNull();
    expect(result.diagnostics.map((diagnostic) => diagnostic.message)).toContain(
      'main "../outside.ts" resolves outside the package directory',
    );
  });

  test("rejects symlinked main targets outside the package", () => {
    const main = process.platform === "win32" ? "./linked/entry.ts" : "./linked.ts";
    const dir = createPackage({
      name: "symlink-main",
      version: "1.0.0",
      publisher: "pstdio",
      main,
      engines: { pstdio: `^${EXTENSION_API_VERSION}` },
    });
    const outsideRoot = mkdtempSync(join(tmpdir(), "pstdio-manifest-outside-"));
    tempDirs.push(outsideRoot);

    if (process.platform === "win32") {
      writeFileSync(join(outsideRoot, "entry.ts"), "export default {};\n");
      symlinkSync(outsideRoot, join(dir, "linked"), "junction");
    } else {
      const outside = join(outsideRoot, "linked.ts");
      writeFileSync(outside, "export default {};\n");
      symlinkSync(outside, join(dir, "linked.ts"));
    }

    const result = readPackageManifest(dir);

    expect(result.manifest).toBeNull();
    expect(result.diagnostics.map((diagnostic) => diagnostic.message)).toContain(
      `main "${main}" resolves outside the package directory`,
    );
  });
});

test("an extension can opt into pst metadata without changing its publisher, scope or permissions", () => {
  const identity = { name: "notes", publisher: "acme", main: "./extension.ts", version: "1.0.0" };
  const range = `^${EXTENSION_API_VERSION}`;
  const pst = { scope: "repo", processEnvironment: ["NOTES_PATH"] };
  const read = (fields: object) => readPackageManifest(createPackage({ ...identity, ...fields }));
  expect(read({ engines: { pst: range }, pst }).manifest).toMatchObject({
    id: "acme.notes",
    enginesPstdio: range,
    pstdio: pst,
  });
  expect(read({ engines: { pst: "^0.6.6" }, pst }).manifest).toBeNull();
  expect(read({ engines: { pst: range }, pst: { scope: "invalid" } }).diagnostics[0]?.message).toContain("pst.scope");
  const legacy = { engines: { pstdio: range, pst: "unrelated" }, pstdio: { scope: "user" }, pst };
  expect(read(legacy).manifest?.pstdio).toEqual({ scope: "user" });
  const previous = { processEnvironment: ["PST_API_TOKEN", "NOTES_PATH"] };
  expect(read({ ...legacy, pstdio: previous }).manifest?.pstdio?.processEnvironment).toEqual(
    previous.processEnvironment,
  );
  expect(read({ engines: { pst: range }, pst: previous }).manifest).toBeNull();
  expect(read({ engines: { pst: range }, pst, pstdio: { scope: "user" } }).manifest).toBeNull();
  expect(read({ engines: { pst: range }, pst: { processEnvironment: ["PSTDIO_API_TOKEN"] } }).manifest).toBeNull();
});
