import { afterEach, expect, spyOn, test } from "bun:test";
import {
  copyFileSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { legacyExtensionApi, recordsExtensionApi } from "pst-api-contracts/extension-host";
import { EXTENSION_API_VERSION } from "pst-api-contracts/extension-kernel";
import { acquireFileMutationLock } from "pst-paths";
import type { ExtensionDiagnostic } from "../types/runtime";
import { extensionLoadKey, loadExtensionPackage } from "./loader";
import { stopExtensionPreparation } from "./preparation-client";
import { prepareRevision } from "./prepare-revision";
import {
  acceptedRevisionPath,
  acceptPreparedRevision,
  canRebuildAdoptedSource,
  inspectExtensionLoadKey,
  preparedCacheRoot,
  preparedRevisionState,
  prepareExtensionRevision,
  readAcceptedRevision,
  releaseBundleHost,
  releaseBundleManifest,
  runsOnThisHost,
} from "./prepared-revision";

const roots: string[] = [];
const previousHome = process.env.PSTDIO_HOME;
afterEach(async () => {
  await stopExtensionPreparation();
  if (previousHome === undefined) delete process.env.PSTDIO_HOME;
  else process.env.PSTDIO_HOME = previousHome;
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
const fixture = (range = `^${EXTENSION_API_VERSION}`) => {
  const root = mkdtempSync(join(tmpdir(), "prepared-extension-"));
  roots.push(root);
  process.env.PSTDIO_HOME = join(root, "home");
  const source = join(root, "source");
  mkdirSync(source);
  writeFileSync(
    join(source, "package.json"),
    JSON.stringify({
      name: "prepared",
      publisher: "test",
      version: "1.0.0",
      main: "./extension.ts",
      engines: { pstdio: range },
    }),
  );
  writeFileSync(join(source, "value.txt"), "first");
  writeFileSync(
    join(source, "extension.ts"),
    `import { readFileSync } from "node:fs"; export default { commands: [{ id: "value", ref: { kind: "command", id: "value" }, title: "Value", run: async () => readFileSync(new URL("./value.txt", import.meta.url), "utf8") }] };`,
  );
  return source;
};

test("a host upgrade can replace incompatible acceptance while guarding compatible concurrent revisions", async () => {
  const source = fixture();
  const prepared = await prepareExtensionRevision(source);
  await acceptPreparedRevision(source, prepared);
  writeFileSync(acceptedRevisionPath(source), JSON.stringify({ ...prepared, id: "legacy", host: "previous-format" }));
  expect(await readAcceptedRevision(source)).toBeNull();
  await acceptPreparedRevision(source, prepared, { expectedId: null, expectedState: null });
  expect((await readAcceptedRevision(source))?.id).toBe(prepared.id);
  writeFileSync(join(source, "extension.ts"), "export default { commands: [] };");
  const concurrent = await prepareExtensionRevision(source);
  await acceptPreparedRevision(source, concurrent);
  const error = await acceptPreparedRevision(source, prepared, { expectedId: null, expectedState: null }).then(
    () => undefined,
    (cause: unknown) => cause,
  );
  expect(String(error)).toContain("changed before activation");
  expect((await readAcceptedRevision(source))?.id).toBe(concurrent.id);
});

test("switching storage APIs on one host replaces only incompatible accepted revisions", async () => {
  const source = fixture();
  expect(legacyExtensionApi.apiVersion).toBe(recordsExtensionApi.apiVersion);
  const previous = await prepareExtensionRevision(source, { extensionApiMode: legacyExtensionApi });
  const current = await prepareExtensionRevision(source, { extensionApiMode: recordsExtensionApi });
  expect(previous.id).not.toBe(current.id);
  await acceptPreparedRevision(source, previous);
  expect((await readAcceptedRevision(source, legacyExtensionApi))?.id).toBe(previous.id);
  expect(await readAcceptedRevision(source, recordsExtensionApi)).toBeNull();
  await acceptPreparedRevision(source, current, { expectedId: null, expectedState: null });
  expect((await readAcceptedRevision(source, recordsExtensionApi))?.id).toBe(current.id);
  expect(await readAcceptedRevision(source, legacyExtensionApi)).toBeNull();
  await acceptPreparedRevision(source, previous, { expectedId: null, expectedState: null });
  expect((await readAcceptedRevision(source, legacyExtensionApi))?.id).toBe(previous.id);
});
test("a host rebuild preserves install provenance of the same preparation inputs", async () => {
  const source = fixture();
  const prepared = await prepareExtensionRevision(source);
  const verifiedInstall = { sourcePath: source, ref: "catalog-release" };
  await acceptPreparedRevision(source, { ...prepared, verifiedInstall });
  writeFileSync(
    acceptedRevisionPath(source),
    JSON.stringify({ ...prepared, id: "legacy", host: "previous-host", verifiedInstall }),
  );
  await acceptPreparedRevision(source, prepared, { expectedId: null, expectedState: null });
  expect((await readAcceptedRevision(source))?.verifiedInstall).toEqual(verifiedInstall);
});

test("a shipping 0.7 acceptance without a provider belongs only to PGlite", async () => {
  const source = fixture();
  const prior = await prepareExtensionRevision(source, { extensionApiMode: legacyExtensionApi });
  const shipped = { ...prior, extensionApiMode: undefined, prebuiltRelease: true as const };
  await acceptPreparedRevision(source, shipped);
  writeFileSync(join(dirname(prior.packagePath), releaseBundleManifest), JSON.stringify({ host: releaseBundleHost() }));
  expect((await readAcceptedRevision(source, legacyExtensionApi))?.extensionApiMode).toEqual(legacyExtensionApi);
  expect(await readAcceptedRevision(source, recordsExtensionApi)).toBeNull();
  const diagnostics: ExtensionDiagnostic[] = [];
  const rejected = await loadExtensionPackage({ path: source }, diagnostics, {
    preparedRevision: shipped,
    extensionApiMode: recordsExtensionApi,
  });
  expect(rejected?.definition.commands).toBeUndefined();
  expect(diagnostics[0]?.code).toBe("extension_manifest_unsupported_api_version");
});

test("an inherited legacy release stays bound to its provider when accepted again", async () => {
  const source = fixture("^0.6.7");
  const previous = await prepareExtensionRevision(source, { extensionApiMode: legacyExtensionApi });
  await acceptPreparedRevision(source, previous);
  const oldHost = releaseBundleHost(legacyExtensionApi).replace(EXTENSION_API_VERSION, "0.6.7");
  writeFileSync(join(dirname(previous.packagePath), releaseBundleManifest), JSON.stringify({ host: oldHost }));
  writeFileSync(
    acceptedRevisionPath(source),
    JSON.stringify({
      ...previous,
      extensionApiMode: undefined,
      host: "previous-executable",
      prebuiltRelease: true,
    }),
  );
  expect(await readAcceptedRevision(source, recordsExtensionApi)).toBeNull();
  const inherited = (await readAcceptedRevision(source, legacyExtensionApi))!;
  await acceptPreparedRevision(source, inherited, { expectedState: preparedRevisionState(inherited) });
  expect((await readAcceptedRevision(source, legacyExtensionApi))?.id).toBe(previous.id);
});

const adoptOnPreviousHost = async (
  version = "0.6.6",
  source = fixture(`^${version}`),
  extensionApiMode = version === EXTENSION_API_VERSION ? recordsExtensionApi : legacyExtensionApi,
) => {
  const previous = await prepareExtensionRevision(source, { extensionApiMode });
  const host = previous.host.split(":");
  host[2] = version;
  host[3] = "previous-executable";
  if (version === "0.6.3") host.splice(1, 1);
  // There is no reusable current-host descriptor on the upgrading machine.
  rmSync(join(preparedCacheRoot(), "revisions", previous.id, "revision.json"));
  const verifiedInstall = { sourcePath: source, ref: "catalog-release" };
  await acceptPreparedRevision(source, previous);
  const inherited = {
    ...previous,
    extensionApiMode: version === EXTENSION_API_VERSION ? previous.extensionApiMode : undefined,
    id: "inherited",
    host: host.join(":"),
    verifiedInstall,
    webviews: { missing: { id: "missing", distDir: join(source, "evicted") } },
  };
  writeFileSync(acceptedRevisionPath(source), JSON.stringify(inherited));
  return { source, previous, inherited, extensionApiMode };
};

test.each([
  ["0.6.6", "^0.6.6"],
  ["0.6.3", "^0.6.3"],
  [EXTENSION_API_VERSION, `^${EXTENSION_API_VERSION}`],
  [EXTENSION_API_VERSION, "^0.6.7"],
])("0.7 rebuilds an adopted %s snapshot for %s without activating an offline draft", async (version, range) => {
  const { source, previous, inherited, extensionApiMode } = await adoptOnPreviousHost(
    version,
    fixture(range),
    range === "^0.6.7" ? legacyExtensionApi : undefined,
  );
  const otherProvider = extensionApiMode === recordsExtensionApi ? legacyExtensionApi : recordsExtensionApi;
  await stopExtensionPreparation();
  writeFileSync(join(source, "value.txt"), "draft");
  writeFileSync(join(source, "extension.ts"), "throw new Error('unadopted');");
  expect(await readAcceptedRevision(source, otherProvider)).toBeNull();
  const accepted = await readAcceptedRevision(source, extensionApiMode);
  expect(accepted?.id).toBe(inherited.id);
  expect(runsOnThisHost(accepted)).toBe(false);
  const diagnostics: never[] = [];
  const loaded = await loadExtensionPackage({ path: source }, diagnostics, {
    preparedRevision: accepted!,
    extensionApiMode,
  });
  expect(diagnostics).toEqual([]);
  rmSync(previous.packagePath, { recursive: true, force: true });
  expect(await loaded!.definition.commands![0].run({} as never, {})).toBe("first");
  const active = await readAcceptedRevision(source, extensionApiMode);
  expect(active?.host).toBe(previous.host);
  expect(active?.webviews).toBeUndefined();
  expect(active?.sourceHash).toBe(previous.sourceHash);
  expect(readFileSync(join(source, "value.txt"), "utf8")).toBe("draft");
  writeFileSync(join(source, "extension.ts"), "export default {};");
  const updated = await prepareExtensionRevision(source, { extensionApiMode });
  await acceptPreparedRevision(source, updated, { expectedId: active?.id });
  expect((await readAcceptedRevision(source, extensionApiMode))?.id).toBe(updated.id);
});

test("the legacy host keeps a locally compatible extension on its adopted 0.7 snapshot after a rebuild", async () => {
  const { source, inherited } = await adoptOnPreviousHost(EXTENSION_API_VERSION, fixture("^0.6.7"), legacyExtensionApi);
  writeFileSync(join(source, "extension.ts"), "throw new Error('unadopted');");
  expect((await readAcceptedRevision(source, legacyExtensionApi))?.id).toBe(inherited.id);
  expect(await readAcceptedRevision(source, recordsExtensionApi)).toBeNull();
});

test("same-API source recovery requires a matching explicit snapshot layout and an eligible local manifest", async () => {
  const { previous, inherited } = await adoptOnPreviousHost(EXTENSION_API_VERSION, undefined, legacyExtensionApi);
  const [format, layout, api, executable, platform, arch] = inherited.host.split(":");
  const eligible = (...fields: string[]) =>
    canRebuildAdoptedSource({ ...inherited, host: fields.join(":") }, legacyExtensionApi);
  expect(canRebuildAdoptedSource(previous, legacyExtensionApi)).toBe(false);
  expect(canRebuildAdoptedSource({ ...inherited, prebuiltRelease: true }, legacyExtensionApi)).toBe(false);
  expect(eligible(format, api, executable, platform, arch)).toBe(false);
  expect(eligible(format, "other-layout", api, executable, platform, arch)).toBe(false);
  expect(eligible(format, layout, "0.7.1", executable, platform, arch)).toBe(false);
  expect(eligible(format, layout, api, "", platform, arch)).toBe(false);
  expect(eligible(format, layout, api, executable, platform, "other-arch")).toBe(false);
  expect(eligible(format, layout, api, executable, platform, arch, "extra")).toBe(false);
  for (const enginesPstdio of ["^0.6.8", "^0.6.7 || ^0.7.1"]) {
    const manifest = { ...inherited.manifest, enginesPstdio };
    expect(canRebuildAdoptedSource({ ...inherited, manifest }, legacyExtensionApi)).toBe(false);
  }
});

test("rebundling unchanged 0.6 inputs keeps their verified install origin", async () => {
  const { source, inherited } = await adoptOnPreviousHost();
  const diagnostics: never[] = [];
  await loadExtensionPackage({ path: source }, diagnostics, {
    preparedRevision: inherited,
    extensionApiMode: legacyExtensionApi,
  });
  expect(diagnostics).toEqual([]);
  expect((await readAcceptedRevision(source, legacyExtensionApi))?.verifiedInstall).toEqual(inherited.verifiedInstall);
});

test("an absolute import changed offline cannot run under the adopted identity", async () => {
  const source = fixture("^0.6.6");
  const helper = join(source, "..", "helper.ts");
  writeFileSync(helper, 'export const value = "original";');
  writeFileSync(
    join(source, "extension.ts"),
    `import { value } from ${JSON.stringify(pathToFileURL(helper).href)}; export default { commands: [{ id: "get", title: value }] };`,
  );
  const { inherited } = await adoptOnPreviousHost("0.6.6", source);
  writeFileSync(helper, 'export const value = "edited";');
  const diagnostics: ExtensionDiagnostic[] = [];
  const loaded = await loadExtensionPackage({ path: source }, diagnostics, {
    preparedRevision: inherited,
    extensionApiMode: legacyExtensionApi,
  });
  expect(loaded?.definition.commands).toBeUndefined();
  expect(diagnostics[0]?.message).toContain("Reload");
  expect((await readAcceptedRevision(source, legacyExtensionApi))?.id).toBe(inherited.id);
});

test("a failed reload can restore the adopted snapshot before its first rebuild", async () => {
  const { source } = await adoptOnPreviousHost();
  const inherited = (await readAcceptedRevision(source, legacyExtensionApi))!;
  writeFileSync(join(source, "extension.ts"), "export default {};");
  const updated = await prepareExtensionRevision(source, { extensionApiMode: legacyExtensionApi });
  await acceptPreparedRevision(source, updated, { expectedState: preparedRevisionState(inherited) });
  rmSync(inherited.entryPath);
  await acceptPreparedRevision(source, inherited, { expectedState: preparedRevisionState(updated) });
  expect((await readAcceptedRevision(source, legacyExtensionApi))?.id).toBe(inherited.id);
});

test("a previous host snapshot can be rebuilt on Records with explicit support for both APIs", async () => {
  const { source } = await adoptOnPreviousHost("0.6.7", fixture("^0.6.7 || ^0.7.0"));
  const accepted = await readAcceptedRevision(source, recordsExtensionApi);
  expect(accepted?.id).toBe("inherited");
  const diagnostics: ExtensionDiagnostic[] = [];
  const loaded = await loadExtensionPackage({ path: source }, diagnostics, {
    preparedRevision: accepted!,
    extensionApiMode: recordsExtensionApi,
  });
  expect(diagnostics).toEqual([]);
  expect(loaded?.preparedRevision?.extensionApiMode).toEqual(recordsExtensionApi);
  expect((await readAcceptedRevision(source, recordsExtensionApi))?.id).toBe(loaded?.preparedRevision?.id);
  expect(await readAcceptedRevision(source, legacyExtensionApi)).toBeNull();
});

test("accepted artifacts survive worker restart and offline source edits", async () => {
  const source = fixture();
  const prepared = await prepareExtensionRevision(source);
  await acceptPreparedRevision(source, prepared);
  await stopExtensionPreparation();
  writeFileSync(join(source, "value.txt"), "changed while closed");
  writeFileSync(join(source, "extension.ts"), "throw new Error('unaccepted source');");
  const accepted = await readAcceptedRevision(source);
  expect(accepted?.id).toBe(prepared.id);
  const diagnostics: never[] = [];
  const loaded = await loadExtensionPackage({ path: source }, diagnostics, { preparedRevision: accepted! });
  expect(diagnostics).toEqual([]);
  expect(await loaded!.definition.commands![0].run({} as never, {})).toBe("first");
});

test("unchanged preparation shares artifacts and dependency byte changes invalidate them", async () => {
  const source = fixture();
  const dependency = join(source, "node_modules", "owned-dependency");
  mkdirSync(dependency, { recursive: true });
  writeFileSync(
    join(dependency, "package.json"),
    JSON.stringify({ name: "owned-dependency", version: "1.0.0", main: "index.js" }),
  );
  const manifest = JSON.parse(readFileSync(join(source, "package.json"), "utf8"));
  manifest.dependencies = { "owned-dependency": "1.0.0" };
  writeFileSync(join(source, "package.json"), JSON.stringify(manifest));
  writeFileSync(join(dependency, "index.js"), 'export const value = "first";');
  writeFileSync(
    join(source, "extension.ts"),
    'import { value } from "owned-dependency"; export default { commands: [{ id: "value", ref: { kind: "command", id: "value" }, title: "Value", run: async () => value }] };',
  );
  const [first, concurrent] = await Promise.all([prepareExtensionRevision(source), prepareExtensionRevision(source)]);
  expect(first.id).toBe(concurrent.id);
  expect((await prepareExtensionRevision(source)).entryPath).toBe(first.entryPath);
  await acceptPreparedRevision(source, first);
  writeFileSync(join(dependency, "index.js"), 'export const value = "second";');
  const next = await prepareExtensionRevision(source);
  expect(next.id).not.toBe(first.id);
  expect((await readAcceptedRevision(source))?.id).toBe(first.id);
  const loaded = await loadExtensionPackage({ path: source }, [], { preparedRevision: next });
  expect(await loaded!.definition.commands![0].run({} as never, {})).toBe("second");
});

test("a lease deadline does not rebuild a healthy cached revision or start a second wait", async () => {
  const source = fixture();
  const first = await prepareRevision(source);
  const lock = join(preparedCacheRoot(), "maintenance");
  const release = acquireFileMutationLock(lock);
  const start = Date.now();
  const clock = spyOn(Date, "now").mockReturnValue(start);
  const pending = prepareRevision(source).catch((error: Error) => error.message);
  try {
    try {
      const waiting = () => readdirSync(`${lock}.lock`).some((file) => file.endsWith(".waiting"));
      for (let attempt = 0; attempt < 2000 && !waiting(); attempt++) await Bun.sleep(1);
      expect(waiting()).toBe(true);
      clock.mockReturnValue(start + 5001);
    } finally {
      release();
    }
    expect(await pending).toBe("Timed out waiting for file mutation ownership");
    expect((await prepareRevision(source)).entryPath).toBe(first.entryPath);
  } finally {
    clock.mockRestore();
  }
});

test("preparation rebuilds an entry removed by maintenance ahead of its lease", async () => {
  const source = fixture();
  const first = await prepareExtensionRevision(source);
  const lock = join(preparedCacheRoot(), "maintenance");
  const release = acquireFileMutationLock(lock);
  const pending = prepareExtensionRevision(source);
  try {
    const waiting = () => readdirSync(`${lock}.lock`).some((file) => file.endsWith(".waiting"));
    for (let attempt = 0; attempt < 2000 && !waiting(); attempt++) await Bun.sleep(1);
    expect(waiting()).toBe(true);
    rmSync(first.entryPath);
  } finally {
    release();
  }
  const repaired = await pending;
  expect(readFileSync(repaired.entryPath, "utf8").length).toBeGreaterThan(0);
});

test("missing artifacts invalidate only their accepted revision", async () => {
  const source = fixture();
  const first = await prepareExtensionRevision(source);
  await acceptPreparedRevision(source, first);
  rmSync(first.entryPath);
  expect(await readAcceptedRevision(source)).toBeNull();
  const repaired = await prepareExtensionRevision(source);
  expect(readFileSync(repaired.entryPath, "utf8").length).toBeGreaterThan(0);
});

test("dependencies selected by package exports keep their own dependency closure", async () => {
  const source = fixture();
  const parent = join(source, "node_modules", "parent-dependency");
  const leaf = join(source, "node_modules", "leaf-dependency");
  mkdirSync(parent, { recursive: true });
  mkdirSync(leaf);
  writeFileSync(
    join(parent, "package.json"),
    JSON.stringify({
      name: "parent-dependency",
      version: "1.0.0",
      main: "legacy.js",
      exports: "./actual.js",
      dependencies: { "leaf-dependency": "1.0.0" },
    }),
  );
  writeFileSync(join(parent, "legacy.js"), "export const value = 'legacy';");
  writeFileSync(join(parent, "actual.js"), "export { value } from 'leaf-dependency';");
  writeFileSync(
    join(leaf, "package.json"),
    JSON.stringify({ name: "leaf-dependency", version: "1.0.0", main: "index.js" }),
  );
  writeFileSync(join(leaf, "index.js"), "export const value = 'export-selected';");
  writeFileSync(
    join(source, "extension.ts"),
    'import { value } from "parent-dependency"; export default { commands: [{ id: "value", ref: { kind: "command", id: "value" }, title: "Value", run: async () => value }] };',
  );
  const loaded = await loadExtensionPackage({ path: source }, []);
  expect(await loaded!.definition.commands![0].run({} as never, {})).toBe("export-selected");
});

test("managed agent executables resolve from the immutable revision after dependency replacement", async () => {
  const source = fixture();
  const manifest = JSON.parse(readFileSync(join(source, "package.json"), "utf8"));
  manifest.dependencies = { "managed-agent": "1.0.0" };
  writeFileSync(join(source, "package.json"), JSON.stringify(manifest));
  const dependency = join(source, "node_modules", "managed-agent");
  mkdirSync(dependency, { recursive: true });
  writeFileSync(
    join(dependency, "package.json"),
    JSON.stringify({ name: "managed-agent", version: "1.0.0", main: "index.cjs" }),
  );
  writeFileSync(join(dependency, "index.cjs"), 'module.exports = "managed original";');
  writeFileSync(
    join(source, "extension.ts"),
    `import { createRequire } from "node:module"; const require = createRequire(import.meta.url); export default { commands: [{ id: "value", ref: { kind: "command", id: "value" }, title: "Value", run: async () => require("managed-agent") }] };`,
  );
  const revision = await prepareExtensionRevision(source);
  rmSync(join(source, "node_modules"), { recursive: true });
  const loaded = await loadExtensionPackage({ path: source }, [], {
    preparedRevision: revision,
    immutableAssets: true,
  });
  expect(await loaded!.definition.commands![0].run({} as never, {})).toBe("managed original");
});

const nestedAgentFixture = () => {
  const shallow = fixture();
  // Installs and working trees can live deep below the user's home folder.
  const source = join(dirname(shallow), ...Array.from({ length: 6 }, () => "nested-extension-directory"), "source");
  mkdirSync(dirname(source), { recursive: true });
  renameSync(shallow, source);
  const manifest = JSON.parse(readFileSync(join(source, "package.json"), "utf8"));
  manifest.dependencies = { "managed-agent": "1.0.0" };
  writeFileSync(join(source, "package.json"), JSON.stringify(manifest));
  const dependency = join(source, "node_modules", "managed-agent");
  mkdirSync(dependency, { recursive: true });
  writeFileSync(
    join(dependency, "package.json"),
    JSON.stringify({ name: "managed-agent", version: "1.0.0", main: "index.cjs" }),
  );
  writeFileSync(join(dependency, "index.cjs"), "module.exports = __dirname;");
  writeFileSync(
    join(source, "extension.ts"),
    `import { createRequire } from "node:module"; const require = createRequire(import.meta.url); export default { commands: [{ id: "value", ref: { kind: "command", id: "value" }, title: "Value", run: async () => require("managed-agent") }] };`,
  );
  return { source, dependency };
};

test("a prepared revision keeps a short location however deep its source is", async () => {
  const { source } = nestedAgentFixture();
  const revision = await prepareExtensionRevision(source);
  const location = relative(preparedCacheRoot(), revision.packagePath).split(sep);
  expect(location).toEqual(["revisions", revision.id, expect.stringMatching(/^[a-f0-9]{8}$/), "tree"]);
  expect(revision.id).toMatch(/^[a-f0-9]{16}$/);
  const loaded = await loadExtensionPackage({ path: source }, [], {
    preparedRevision: revision,
    immutableAssets: true,
  });
  const directory = (await loaded!.definition.commands![0].run({} as never, {})) as string;
  expect(realpathSync(directory)).toBe(realpathSync(join(revision.packagePath, "node_modules", "managed-agent")));
});

// Windows cannot start a program whose path exceeds MAX_PATH unless the caller opts into long paths,
// and bundled agent CLIs relaunch themselves through their own plain executable path.
test.skipIf(process.platform !== "win32")(
  "a dependency's executable starts from a prepared revision of a deeply nested extension",
  async () => {
    const { source, dependency } = nestedAgentFixture();
    // A hard link avoids copying Bun, but cannot cross volumes.
    try {
      linkSync(process.execPath, join(dependency, "agent.exe"));
    } catch {
      copyFileSync(process.execPath, join(dependency, "agent.exe"));
    }
    const revision = await prepareExtensionRevision(source);
    const executable = join(revision.packagePath, "node_modules", "managed-agent", "agent.exe");
    expect(join(dependency, "agent.exe").length + preparedCacheRoot().length).toBeGreaterThan(260);
    const result = Bun.spawnSync([executable, "--version"]);
    expect(result.exitCode).toBe(0);
    expect(result.stdout.toString().trim()).toBe(Bun.version);
  },
);

for (const resolution of ["computed import", "package imports alias"])
  test(`accepted revisions retain dependencies reached through ${resolution}`, async () => {
    const source = fixture();
    const manifest = JSON.parse(readFileSync(join(source, "package.json"), "utf8"));
    manifest.dependencies = { "dynamic-dependency": "1.0.0" };
    if (resolution === "package imports alias")
      manifest.imports = { "#value/*": "./wrong/*.ts", "#value/specific/*": "./*.ts" };
    writeFileSync(join(source, "package.json"), JSON.stringify(manifest));
    const dependency = join(source, "node_modules", "dynamic-dependency");
    mkdirSync(dependency, { recursive: true });
    writeFileSync(
      join(dependency, "package.json"),
      JSON.stringify({ name: "dynamic-dependency", version: "1.0.0", main: "index.js" }),
    );
    writeFileSync(join(dependency, "index.js"), 'export const value = "retained";');
    writeFileSync(join(source, "alias.ts"), 'export { value } from "dynamic-dependency";');
    const implementation =
      resolution === "computed import"
        ? 'const name = "dynamic-dependency"; const read = async () => (await import(name)).value;'
        : 'import { value } from "#value/specific/alias"; const read = async () => value;';
    writeFileSync(
      join(source, "extension.ts"),
      `${implementation} export default { commands: [{ id: "value", ref: { kind: "command", id: "value" }, title: "Value", run: read }] };`,
    );
    const revision = await prepareExtensionRevision(source);
    rmSync(join(source, "node_modules"), { recursive: true });
    const loaded = await loadExtensionPackage({ path: source }, [], {
      preparedRevision: revision,
      immutableAssets: true,
    });
    expect(await loaded!.definition.commands![0].run({} as never, {})).toBe("retained");
  });

test("dependency assets remain relative to their immutable dependency module", async () => {
  const source = fixture();
  const dependency = join(source, "node_modules", "asset-reader");
  mkdirSync(dependency, { recursive: true });
  writeFileSync(
    join(dependency, "package.json"),
    JSON.stringify({ name: "asset-reader", version: "1.0.0", main: "index.js" }),
  );
  writeFileSync(
    join(dependency, "index.js"),
    'import { readFileSync } from "node:fs"; export const read = () => readFileSync(new URL("./value.txt", import.meta.url), "utf8");',
  );
  writeFileSync(join(dependency, "value.txt"), "dependency asset");
  writeFileSync(
    join(source, "extension.ts"),
    'import { read } from "asset-reader"; export default { commands: [{ id: "value", ref: { kind: "command", id: "value" }, title: "Value", run: async () => read() }] };',
  );
  const revision = await prepareExtensionRevision(source);
  rmSync(join(source, "node_modules"), { recursive: true });
  const loaded = await loadExtensionPackage({ path: source }, [], {
    preparedRevision: revision,
    immutableAssets: true,
  });
  expect(await loaded!.definition.commands![0].run({} as never, {})).toBe("dependency asset");
});

for (const kind of ["alias", "absolute", "file URL", "extensionless", "directory"])
  test(`external compiler configuration and ${kind} assets are frozen with the accepted runtime`, async () => {
    const source = fixture();
    const root = join(source, "..");
    mkdirSync(join(root, "shared"));
    writeFileSync(
      join(root, "compiler.json"),
      JSON.stringify({ compilerOptions: { baseUrl: ".", paths: { "@shared/*": ["./shared/*"] } } }),
    );
    writeFileSync(join(source, "tsconfig.json"), JSON.stringify({ extends: "../compiler.json" }));
    writeFileSync(join(root, "shared", "index.ts"), 'export { value } from "./helper";');
    writeFileSync(join(root, "shared", "value.txt"), "first external");
    writeFileSync(
      join(root, "shared", "helper.ts"),
      'import { readFileSync } from "node:fs"; export const value = () => readFileSync(new URL("./value.txt", import.meta.url), "utf8");',
    );
    const inputs = {
      alias: "@shared/helper",
      absolute: join(root, "shared", "helper.ts"),
      "file URL": pathToFileURL(join(root, "shared", "helper.ts")).href,
      extensionless: join(root, "shared", "helper"),
      directory: join(root, "shared"),
    };
    writeFileSync(
      join(source, "extension.ts"),
      `import { value } from ${JSON.stringify(inputs[kind as keyof typeof inputs])}; export default { commands: [{ id: "value", ref: { kind: "command", id: "value" }, title: "Value", run: async () => value() }] };`,
    );
    const first = await prepareExtensionRevision(source);
    await acceptPreparedRevision(source, first);
    writeFileSync(join(root, "shared", "value.txt"), "second external");
    const next = await prepareExtensionRevision(source);
    expect(next.id).not.toBe(first.id);
    expect(next.loadKey).not.toBe(first.loadKey);
    const accepted = await loadExtensionPackage({ path: source }, [], { preparedRevision: first });
    expect(await accepted!.definition.commands![0].run({} as never, {})).toBe("first external");
    writeFileSync(
      join(root, "compiler.json"),
      JSON.stringify({ compilerOptions: { baseUrl: ".", paths: { "@shared/*": ["./shared/*"] }, jsx: "react" } }),
    );
    expect((await prepareExtensionRevision(source)).loadKey).not.toBe(next.loadKey);
  });

for (const mode of ["static", "opaque"])
  test(`nested ${mode} imports retain their own package resolution beside a root dependency`, async () => {
    const source = fixture();
    const manifest = JSON.parse(readFileSync(join(source, "package.json"), "utf8"));
    manifest.dependencies = { foo: "1.0.0" };
    writeFileSync(join(source, "package.json"), JSON.stringify(manifest));
    for (const [folder, value] of [
      ["node_modules/foo", "root"],
      ["src/node_modules/foo", "nested"],
    ]) {
      const dependency = join(source, folder!);
      mkdirSync(dependency, { recursive: true });
      writeFileSync(
        join(dependency, "package.json"),
        JSON.stringify({ name: "foo", version: "1.0.0", main: "index.js" }),
      );
      writeFileSync(join(dependency, "index.js"), `export const value = ${JSON.stringify(value)};`);
    }
    writeFileSync(
      join(source, "src", "helper.ts"),
      mode === "static"
        ? 'export { value as nested } from "foo";'
        : 'import { createRequire } from "node:module"; const load = createRequire(import.meta.url); const name = "foo"; export const nested = load(name).value;',
    );
    writeFileSync(
      join(source, "extension.ts"),
      'import { value } from "foo"; import { nested } from "./src/helper"; export default { commands: [{ id: "value", ref: { kind: "command", id: "value" }, title: "Value", run: async () => value + ":" + nested }] };',
    );
    const revision = await prepareExtensionRevision(source);
    const loaded = await loadExtensionPackage({ path: source }, [], { preparedRevision: revision });
    expect(await loaded!.definition.commands![0].run({} as never, {})).toBe("root:nested");
  });

test("runtime load identity includes own modules reached through compiler aliases", async () => {
  const source = fixture();
  writeFileSync(join(source, "tsconfig.json"), JSON.stringify({ compilerOptions: { paths: { "@local/*": ["./*"] } } }));
  writeFileSync(join(source, "helper.ts"), 'export const value = "first";');
  writeFileSync(
    join(source, "extension.ts"),
    'import { value } from "@local/helper"; export default { commands: [{ id: "value", ref: { kind: "command", id: "value" }, title: "Value", run: async () => value }] };',
  );
  const first = await prepareExtensionRevision(source);
  writeFileSync(join(source, "helper.ts"), 'export const value = "second";');
  const second = await prepareExtensionRevision(source);
  expect(second.loadKey).not.toBe(first.loadKey);
  const loaded = await loadExtensionPackage({ path: source }, [], { preparedRevision: second });
  expect(await loaded!.definition.commands![0].run({} as never, {})).toBe("second");
});

test("shared source records retain one physical ancestor dependency binding", async () => {
  const source = fixture();
  const root = join(source, "..");
  const dependency = join(root, "store", "foo");
  mkdirSync(dependency, { recursive: true });
  mkdirSync(join(root, "node_modules"));
  mkdirSync(join(root, "shared"));
  writeFileSync(join(dependency, "package.json"), JSON.stringify({ name: "foo", version: "1.0.0", main: "index.js" }));
  writeFileSync(join(dependency, "index.js"), 'export const value = "shared";');
  symlinkSync(dependency, join(root, "node_modules", "foo"), "junction");
  writeFileSync(join(root, "shared", "helper.ts"), 'export { value as sibling } from "foo";');
  writeFileSync(
    join(source, "extension.ts"),
    'import { value } from "foo"; import { sibling } from "../shared/helper"; export default { commands: [{ id: "value", ref: { kind: "command", id: "value" }, title: "Value", run: async () => value + ":" + sibling }] };',
  );
  const revision = await prepareExtensionRevision(source);
  const loaded = await loadExtensionPackage({ path: source }, [], { preparedRevision: revision });
  expect(await loaded!.definition.commands![0].run({} as never, {})).toBe("shared:shared");
});

test("an inherited compiler config without aliases leaves unused dependencies out of runtime identity", async () => {
  const source = fixture();
  writeFileSync(join(source, "tsconfig.json"), JSON.stringify({ extends: "./base.json" }));
  writeFileSync(join(source, "base.json"), JSON.stringify({ compilerOptions: { strict: true } }));
  const manifest = JSON.parse(readFileSync(join(source, "package.json"), "utf8"));
  manifest.dependencies = { unused: "1.0.0" };
  writeFileSync(join(source, "package.json"), JSON.stringify(manifest));
  const dependency = join(source, "node_modules", "unused");
  mkdirSync(dependency, { recursive: true });
  writeFileSync(
    join(dependency, "package.json"),
    JSON.stringify({ name: "unused", version: "1.0.0", main: "index.js" }),
  );
  writeFileSync(join(dependency, "index.js"), 'export const value = "first";');
  const first = await prepareExtensionRevision(source);
  writeFileSync(join(dependency, "index.js"), 'export const value = "second";');
  expect((await prepareExtensionRevision(source)).entryPath).toBe(first.entryPath);
});

test("later preparation observes a changed dependency export without a version change", async () => {
  const source = fixture();
  const dependency = join(source, "node_modules", "owned-dependency");
  mkdirSync(dependency, { recursive: true });
  const manifest = join(dependency, "package.json");
  const writeManifest = (entry: string) =>
    writeFileSync(manifest, JSON.stringify({ name: "owned-dependency", version: "1.0.0", exports: `./${entry}.js` }));
  writeManifest("first");
  writeFileSync(join(dependency, "first.js"), 'export const value = "first";');
  writeFileSync(join(dependency, "second.js"), 'export const value = "second";');
  writeFileSync(
    join(source, "extension.ts"),
    'import { value } from "owned-dependency"; export default { commands: [{ id: "value", ref: { kind: "command", id: "value" }, title: "Value", run: async () => value }] };',
  );
  const first = await prepareExtensionRevision(source);
  await acceptPreparedRevision(source, first);
  writeManifest("second");
  const second = await prepareExtensionRevision(source);
  expect(second.id).not.toBe(first.id);
  expect((await readAcceptedRevision(source))?.id).toBe(first.id);
  const loaded = await loadExtensionPackage({ path: source }, [], { preparedRevision: second });
  expect(await loaded!.definition.commands![0].run({} as never, {})).toBe("second");
});

test("large dependency assets include bytes beyond the hashing buffer in revision identity", async () => {
  const source = fixture();
  const dependency = join(source, "node_modules", "large-asset");
  mkdirSync(dependency, { recursive: true });
  writeFileSync(join(dependency, "package.json"), JSON.stringify({ name: "large-asset", main: "index.js" }));
  writeFileSync(join(dependency, "index.js"), 'export const asset = new URL("./asset.bin", import.meta.url);');
  const asset = Buffer.alloc(9 * 1024 * 1024 + 17, 1);
  writeFileSync(join(dependency, "asset.bin"), asset);
  writeFileSync(
    join(source, "extension.ts"),
    'import { asset } from "large-asset"; export default { value: asset.href };',
  );
  const first = await prepareExtensionRevision(source);
  asset[asset.length - 1] = 2;
  writeFileSync(join(dependency, "asset.bin"), asset);
  const second = await prepareExtensionRevision(source);
  expect(second.id).not.toBe(first.id);
});

for (const mode of ["paths", "baseUrl"])
  test(`resolved ${mode} configuration retains used modules without unused dependencies`, async () => {
    const source = fixture();
    writeFileSync(
      join(source, "tsconfig.json"),
      JSON.stringify({ compilerOptions: mode === "paths" ? { paths: { "@local/*": ["./*"] } } : { baseUrl: "." } }),
    );
    const dependency = join(source, "node_modules", "unused");
    mkdirSync(dependency, { recursive: true });
    writeFileSync(join(dependency, "package.json"), JSON.stringify({ name: "unused", main: "index.js" }));
    const manifest = JSON.parse(readFileSync(join(source, "package.json"), "utf8"));
    manifest.dependencies = { unused: "1.0.0" };
    writeFileSync(join(source, "package.json"), JSON.stringify(manifest));
    writeFileSync(join(dependency, "index.js"), "export const unused = 1;");
    writeFileSync(join(source, "helper.ts"), 'export const value = "first";');
    writeFileSync(
      join(source, "extension.ts"),
      `import { value } from "${mode === "paths" ? "@local/helper" : "helper"}"; export default { commands: [{ id: "value", ref: { kind: "command", id: "value" }, title: "Value", run: async () => value }] };`,
    );
    const first = await prepareExtensionRevision(source);
    writeFileSync(join(dependency, "index.js"), "export const unused = 2;");
    expect((await prepareExtensionRevision(source)).id).toBe(first.id);
    writeFileSync(join(source, "helper.ts"), 'export const value = "second";');
    const second = await prepareExtensionRevision(source);
    expect(second.id).not.toBe(first.id);
    const loaded = await loadExtensionPackage({ path: source }, [], { preparedRevision: second });
    expect(await loaded!.definition.commands![0].run({} as never, {})).toBe("second");
  });

test("a relative baseUrl above the extension folder still resolves aliases in the prepared copy", async () => {
  const source = fixture();
  const root = join(source, "..");
  mkdirSync(join(root, "lib"));
  writeFileSync(join(root, "lib", "helper.ts"), 'export const value = "above";');
  writeFileSync(
    join(source, "tsconfig.json"),
    JSON.stringify({ compilerOptions: { baseUrl: "..", paths: { "@lib/*": ["lib/*"] } } }),
  );
  writeFileSync(
    join(source, "extension.ts"),
    `import { value } from "@lib/helper"; export default { commands: [{ id: "value", ref: { kind: "command", id: "value" }, title: "Value", run: async () => value }] };`,
  );
  const revision = await prepareExtensionRevision(source);
  const loaded = await loadExtensionPackage({ path: source }, [], { preparedRevision: revision });
  expect(await loaded!.definition.commands![0].run({} as never, {})).toBe("above");
});

test("worker load identity preserves unsupported-manifest diagnostics without rejecting discovery", async () => {
  const source = fixture();
  const path = join(source, "package.json");
  const manifest = JSON.parse(readFileSync(path, "utf8"));
  manifest.engines.pstdio = "^999.0.0";
  writeFileSync(path, JSON.stringify(manifest));
  const invalid = await inspectExtensionLoadKey(source);
  expect(invalid).toBe(extensionLoadKey(source));
  expect(invalid).toStartWith("manifest-");
  const rejected = await prepareExtensionRevision(source).then(
    () => null,
    (error: Error) => error,
  );
  expect(rejected?.message).toContain("targets extension API");
  manifest.engines.pstdio = `^${EXTENSION_API_VERSION}`;
  writeFileSync(path, JSON.stringify(manifest));
  expect(await inspectExtensionLoadKey(source)).not.toBe(invalid);
});
