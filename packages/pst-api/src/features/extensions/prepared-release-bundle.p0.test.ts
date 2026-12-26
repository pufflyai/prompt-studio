import { afterEach, expect, spyOn, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { type ExtensionApiMode, legacyExtensionApi, recordsExtensionApi } from "pst-api-contracts/extension-host";
import {
  acceptPreparedRevision,
  loadExtensionPackage,
  preparedRevisionState,
  prepareExtensionRevision,
  readAcceptedRevision,
  stopExtensionPreparation,
} from "pst-extensions";
import { maintainPreparedCache, preparedCacheRoot } from "pst-extensions/prepared-cache";
import { acquireFileMutationLock } from "pst-paths";
import { expectRejection } from "../../test-utils/expect-rejection";
import { checkCandidateSource } from "./extension-candidate";
import { prepareInstallCandidate } from "./extension-install-candidate";
import * as runtime from "./extension-runtime";
import { loadExtensionSource } from "./extension-runtime";
import {
  exportPreparedReleaseBundle,
  importPreparedReleaseBundle,
  readWarmedExtensionRelease,
} from "./prepared-release-bundle";
import { warmExtensionRelease } from "./warm-extension-release";

const previousHome = process.env.PSTDIO_HOME;
const roots: string[] = [];
afterEach(async () => {
  await stopExtensionPreparation();
  if (previousHome === undefined) delete process.env.PSTDIO_HOME;
  else process.env.PSTDIO_HOME = previousHome;
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

// Release installs ship the editable source without its dependency tree; only the prebuilt runtime runs it.
const releaseInstall = async (extensionApiMode: ExtensionApiMode = legacyExtensionApi) => {
  const root = mkdtempSync(join(tmpdir(), "prepared-release-"));
  roots.push(root);
  process.env.PSTDIO_HOME = join(root, "home");
  const source = join(root, "source");
  const dependency = join(source, "node_modules", "release-dependency");
  mkdirSync(dependency, { recursive: true });
  writeFileSync(
    join(source, "package.json"),
    JSON.stringify({
      name: "prepared-release",
      publisher: "test",
      version: "1.0.0",
      main: "./extension.ts",
      engines: { pstdio: `^${extensionApiMode.apiVersion}` },
      dependencies: { "release-dependency": "1.0.0" },
    }),
  );
  mkdirSync(join(source, "src"));
  writeFileSync(join(source, "src", "value.ts"), 'export { value } from "release-dependency";');
  writeFileSync(
    join(source, "extension.ts"),
    `import { value } from "./src/value"; export default { commands: [{ id: "value", ref: { kind: "command", id: "value" }, title: "Value", run: async () => value }] };`,
  );
  writeFileSync(
    join(dependency, "package.json"),
    JSON.stringify({ name: "release-dependency", version: "1.0.0", main: "index.js" }),
  );
  writeFileSync(join(dependency, "index.js"), `export const value = "released";`);
  const sourceSha256 = "a".repeat(64);
  const archive = await exportPreparedReleaseBundle(
    await prepareExtensionRevision(source, { extensionApiMode }),
    sourceSha256,
  );
  rmSync(join(source, "node_modules"), { recursive: true, force: true });
  const path = join(root, "runtime.tgz");
  await Bun.write(path, archive.bytes);
  const release = await importPreparedReleaseBundle(
    { path, descriptor: archive.descriptor, sourceSha256 },
    source,
    sourceSha256,
    false,
    extensionApiMode,
  );
  await acceptPreparedRevision(source, release);
  // The previous executable accepted the release under its own preparation identity.
  const inherited = { ...release, host: "previous-executable" };
  const accepted = join(preparedCacheRoot(), "accepted");
  const [pointer] = readdirSync(accepted).filter((name) => name.endsWith(".json"));
  const pointerPath = join(accepted, pointer!);
  writeFileSync(pointerPath, JSON.stringify(inherited));
  return { source, release, inherited, pointerPath, bundle: { path, descriptor: archive.descriptor, sourceSha256 } };
};

test("reloading a release picks up packages installed under a nested source directory", async () => {
  const { source } = await releaseInstall();
  const dependency = join(source, "src", "node_modules", "release-dependency");
  mkdirSync(dependency, { recursive: true });
  writeFileSync(join(dependency, "package.json"), JSON.stringify({ name: "release-dependency", main: "index.js" }));
  writeFileSync(join(dependency, "index.js"), 'export const value = "nested";');
  const candidate = await checkCandidateSource(source);
  expect(candidate.check.errorCount).toBe(0);
  const commands = candidate.loaded!.definition.commands as { run: () => Promise<string> }[];
  expect(await commands[0]!.run()).toBe("nested");
});

test("repeated prefetch leaves unused warm releases eligible for maintenance", async () => {
  const { source, bundle, release } = await releaseInstall();
  const warmed = await importPreparedReleaseBundle(bundle, source, runtime.hashExtensionSource(source), true);
  const target = {
    url: "https://registry.invalid",
    id: release.manifest.id,
    release: {
      id: release.manifest.id,
      version: release.manifest.version,
      sha256: bundle.sourceSha256,
      enginesPstdio: release.manifest.enginesPstdio,
      withdrawn: false,
      bundles: [bundle.descriptor],
    },
  };
  const signal = new AbortController().signal;
  await warmExtensionRelease(target, signal);
  await warmExtensionRelease(target, signal);
  expect(await Bun.file(warmed.entryPath).exists()).toBe(true);
  await maintainPreparedCache(Date.now() + 7200000);
  expect(await Bun.file(warmed.entryPath).exists()).toBe(false);
});

test("waiting too long for a warm release preserves the lease error instead of requesting a download", async () => {
  const { source, bundle, release } = await releaseInstall();
  await importPreparedReleaseBundle(bundle, source, runtime.hashExtensionSource(source), true);
  const unlock = acquireFileMutationLock(join(preparedCacheRoot(), "maintenance"));
  const start = Date.now();
  const clock = spyOn(Date, "now").mockReturnValue(start);
  const lookup = readWarmedExtensionRelease(bundle.descriptor, {
    id: release.manifest.id,
    version: release.manifest.version,
    sha256: bundle.sourceSha256,
  });
  try {
    await waitForClaims(1);
    clock.mockReturnValue(start + 5001);
    await expectRejection(lookup).toThrow("Timed out waiting for file mutation ownership");
  } finally {
    clock.mockRestore();
    unlock();
    await Promise.allSettled([lookup]);
  }
});

test("a warm release evicted while waiting for maintenance falls back to the registry", async () => {
  const { source, bundle, release } = await releaseInstall();
  await importPreparedReleaseBundle(bundle, source, runtime.hashExtensionSource(source), true);
  const unlock = acquireFileMutationLock(join(preparedCacheRoot(), "maintenance"));
  const cleanup = maintainPreparedCache(Date.now() + 7200000);
  const lookup = readWarmedExtensionRelease(bundle.descriptor, {
    id: release.manifest.id,
    version: release.manifest.version,
    sha256: bundle.sourceSha256,
  });
  try {
    await waitForClaims(2);
  } finally {
    unlock();
    await Promise.allSettled([cleanup, lookup]);
  }
  await cleanup;
  expect(await lookup).toBeUndefined();
});

const waitForClaims = async (count: number) => {
  const claims = () =>
    readdirSync(join(preparedCacheRoot(), "maintenance.lock")).filter((name) => name.endsWith(".waiting")).length;
  for (let attempt = 0; attempt < 1000 && claims() < count; attempt++) await Bun.sleep(1);
  expect(claims()).toBe(count);
};

test("a cancelled prebuilt install drops its claim before validation", async () => {
  const { source, release } = await releaseInstall();
  const preparedRelease = { ...release, sourceHash: runtime.hashExtensionSource(source) };
  const controller = new AbortController();
  const unlock = acquireFileMutationLock(join(preparedCacheRoot(), "maintenance"));
  const validation = spyOn(runtime, "checkExtensionSource");
  const pending = prepareInstallCandidate({
    input: { source: "prepared-release", signal: controller.signal },
    installName: "prepared-release",
    installPath: source,
    targetPath: source,
    extensionsRoot: dirname(source),
    preserveExistingSource: false,
    source: { kind: "named", name: "prepared-release", path: source, ref: "1.0.0", preparedRelease },
  });
  const cancelled = expectRejection(pending);
  try {
    await waitForClaims(1);
    controller.abort(new Error("Cancelled install"));
    await cancelled.toThrow("Cancelled install");
    await waitForClaims(0);
    expect(validation).toHaveBeenCalledTimes(0);
  } finally {
    unlock();
    await Promise.allSettled([pending]);
    validation.mockRestore();
  }
}, 15000);

test("a prebuilt install and a reload can retain leases during worker retirement", async () => {
  const { source, release } = await releaseInstall();
  const preparedRelease = { ...release, sourceHash: runtime.hashExtensionSource(source) };
  const diagnostics: Parameters<typeof loadExtensionPackage>[1] = [];
  const unlock = acquireFileMutationLock(join(preparedCacheRoot(), "maintenance"));
  const validation = spyOn(runtime, "checkExtensionSource");
  const loading = loadExtensionPackage({ path: source }, diagnostics, {
    extensionApiMode: legacyExtensionApi,
    preparedRevision: release,
  });
  const install = prepareInstallCandidate({
    input: { source: "prepared-release" },
    installName: "prepared-release",
    installPath: source,
    targetPath: source,
    extensionsRoot: dirname(source),
    preserveExistingSource: false,
    source: { kind: "named", name: "prepared-release", path: source, ref: "1.0.0", preparedRelease },
  });
  const released = new Promise<number>((resolve) => {
    setImmediate(() => {
      const started = validation.mock.calls.length;
      unlock();
      resolve(started);
    });
  });
  try {
    const [loaded, installed, startedBeforeRelease] = await Promise.all([loading, install, released]);
    expect(startedBeforeRelease).toBe(0);
    expect(validation).toHaveBeenCalledTimes(1);
    expect(installed.check.errorCount).toBe(0);
    expect(loaded?.definition.commands?.[0]?.title).toBe("Value");
    expect(diagnostics).toEqual([]);
  } finally {
    await Promise.allSettled([released, loading, install]);
    validation.mockRestore();
  }
}, 15_000);

test("an updated executable keeps running a release install that has no dependencies to rebuild from", async () => {
  const { source, release } = await releaseInstall();

  const loaded = await loadExtensionSource(source, { accepted: true });

  expect(loaded.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
  expect((loaded.definition.commands as unknown[]).length).toBe(1);
  const previous = await readAcceptedRevision(source, legacyExtensionApi);
  expect(previous?.id).toBe(release.id);

  // An explicit upgrade replaces the inherited release under the same acceptance guard.
  writeFileSync(join(source, "extension.ts"), "export default { commands: [] };");
  const replacement = await prepareExtensionRevision(source, { extensionApiMode: legacyExtensionApi });
  await acceptPreparedRevision(source, replacement, { expectedState: preparedRevisionState(previous) });
  expect((await readAcceptedRevision(source, legacyExtensionApi))?.id).toBe(replacement.id);
});

test.each([
  ["0.6.6", "^0.6.0"],
  ["0.6.7", "^0.6.7"],
  ["0.6.7", "^0.6.7 || ^0.7.0"],
  ["0.7.0", "^0.7.0"],
] as const)("an installed %s release supporting this host runs without rebuilding dependencies", async (version, range) => {
  const extensionApiMode = version === "0.7.0" ? recordsExtensionApi : legacyExtensionApi;
  const { source, inherited, pointerPath } = await releaseInstall(extensionApiMode);
  // Model the declaration accepted by the previous executable alongside its build API.
  inherited.manifest.enginesPstdio = range;
  writeFileSync(pointerPath, JSON.stringify(inherited));
  const manifestPath = join(dirname(inherited.packagePath), "release-bundle.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  const host = manifest.host.split(":");
  host[1] = version;
  writeFileSync(manifestPath, JSON.stringify({ ...manifest, host: host.join(":") }));

  const loaded = await loadExtensionSource(source, { accepted: true, extensionApiMode });

  expect(loaded.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
  const commands = loaded.definition.commands as { run: () => Promise<string> }[];
  expect(await commands[0]!.run()).toBe("released");
  expect((await readAcceptedRevision(source, extensionApiMode))?.id).toBe(inherited.id);
});

const [apiMajor, apiMinor, apiPatch] = legacyExtensionApi.apiVersion.split(".").map(Number);
for (const [name, version, previousRange] of [
  ["an undeclared API line", "0.6.7"],
  ["an API below the declared minimum", "0.6.6", "^0.6.7"],
  ["a newer API patch", `${apiMajor}.${apiMinor}.${apiPatch! + 1}`],
])
  test(`an updated executable rejects an inherited release built for ${name}`, async () => {
    const { source, inherited, pointerPath } = await releaseInstall();
    const manifestPath = join(dirname(inherited.packagePath), "release-bundle.json");
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    const host = manifest.host.split(":");
    host[1] = version;
    writeFileSync(manifestPath, JSON.stringify({ ...manifest, host: host.join(":") }));

    if (previousRange) {
      inherited.manifest.enginesPstdio = previousRange;
      writeFileSync(pointerPath, JSON.stringify(inherited));
    }
    expect(await readAcceptedRevision(source, legacyExtensionApi)).toBeNull();
    const error = await acceptPreparedRevision(source, inherited).then(
      () => undefined,
      (cause: unknown) => cause,
    );
    expect(String(error)).toContain("unavailable or incompatible");
  });

test("an updated executable rejects an inherited release built for a different bundle host", async () => {
  const { source, inherited } = await releaseInstall();
  const manifestPath = join(dirname(inherited.packagePath), "release-bundle.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  writeFileSync(manifestPath, JSON.stringify({ ...manifest, host: `${manifest.host}:other-bun` }));

  expect(await readAcceptedRevision(source, legacyExtensionApi)).toBeNull();
  const error = await acceptPreparedRevision(source, inherited).then(
    () => undefined,
    (cause: unknown) => cause,
  );
  expect(String(error)).toContain("unavailable or incompatible");
});
