import { afterEach, expect, test } from "bun:test";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { type ExtensionApiMode, legacyExtensionApi, recordsExtensionApi } from "pst-api-contracts/extension-host";
import {
  acceptPreparedRevision,
  createPreparationScope,
  loadExtensionPackage,
  normalizeExtensionSources,
  prepareExtensionRevision,
  readAcceptedRevision,
  stopExtensionPreparation,
  withBackgroundPreparation,
} from "pst-extensions";
import { readPublishedWebviewRevision, recordPublishedWebviewRevision } from "pst-extensions/prepared-cache";
import { reportWebviewBuildFailure, reportWebviewBuildSuccess } from "../../services/extension-reload";
import { testLocalServices } from "../../services/local-services.test-fixture";
import { expectRejection } from "../../test-utils/expect-rejection";
import { checkCandidateSource } from "./extension-candidate";
import { createExtensionInstallBatch } from "./extension-install-batch";
import { loadExtensionSource } from "./extension-runtime";
import { createExtensionWebviewAccess } from "./extension-webview-access";
import { readWebviewBuildSignature } from "./extension-webview-build-cache";
import { createExtensionWebviewBuildManager } from "./extension-webview-build-manager";
import { inspectManagedWebviewBuildInputs } from "./extension-webview-build-source";
import { installExtensionSource } from "./install-extension-source";
import { exportPreparedReleaseBundle, importPreparedReleaseBundle } from "./prepared-release-bundle";
import { prepareWebviewArtifact, prepareWebviewArtifacts } from "./prepared-webview";
import { createExtensionSourceCache } from "./project-extension-runtime-sources";
import { createApp, webviewAccess } from "./test-utils/webview-asset-app";
import { buildWorkbenchExtensionMetadata } from "./workbench-extension-metadata";

const previousHome = process.env.PSTDIO_HOME;
const roots: string[] = [];
afterEach(async () => {
  await stopExtensionPreparation();
  if (previousHome === undefined) delete process.env.PSTDIO_HOME;
  else process.env.PSTDIO_HOME = previousHome;
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
const fixture = (mode: ExtensionApiMode = legacyExtensionApi) => {
  const root = mkdtempSync(join(tmpdir(), "prepared-installation-"));
  roots.push(root);
  process.env.PSTDIO_HOME = join(root, "home");
  const source = join(root, "source");
  mkdirSync(source);
  writeFileSync(
    join(source, "package.json"),
    JSON.stringify({
      name: "prepared-install",
      publisher: "test",
      version: "1.0.0",
      main: "./extension.ts",
      engines: { pstdio: `^${mode.apiVersion}` },
    }),
  );
  writeFileSync(
    join(source, "extension.ts"),
    `export default { commands: [{ id: "value", ref: { kind: "command", id: "value" }, title: "Value", run: async () => "accepted" }], views: [{ id: "page", ref: { kind: "view", id: "page" }, title: "Page", body: { kind: "webview", entry: { kind: "package-asset", path: "./main.ts", baseUrl: import.meta.url } } }] };`,
  );
  writeFileSync(join(source, "main.ts"), 'console.log("prepared UI");');
  return { root, source };
};

test("a changed frontend is announced only with its published URL and bytes", async () => {
  const { root, source } = fixture();
  const installed = await installExtensionSource({ source, skipInstall: true });
  await acceptPreparedRevision(source, installed.preparedRevision!);
  const loaded = await loadExtensionPackage({ path: source, sourceKind: "local_path" }, [], {
    extensionApiMode: legacyExtensionApi,
    preparedRevision: installed.preparedRevision,
  });
  if (!loaded) throw new Error("Expected installed extension");
  const runtime = normalizeExtensionSources([loaded]);
  const row = { id: "installed", source_path: source, install_name: installed.installName, updated_at: "initial" };
  const viewId = "test.prepared-install.view.page";
  const cacheRoot = join(root, "webviews");
  const module = join(cacheRoot, row.id, viewId, "dist/module.js");
  const revisions = new Map([["test.prepared-install", "initial"]]);
  const metadataUrl = () => {
    const view = buildWorkbenchExtensionMetadata({
      runtime,
      webviewUrlIssuer: createExtensionWebviewAccess({ signingKey: Buffer.from("publication-test") }),
      installedExtensionIdsByExtensionId: new Map([["test.prepared-install", row.id]]),
      assetRevisionsByExtensionId: revisions,
      installNamesByExtensionId: new Map(),
      webviewCacheRoot: cacheRoot,
    }).views[0]!;
    if (view.body.kind !== "webview") throw new Error("Expected webview");
    return view.body.webview.moduleUrl;
  };
  const reporting = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const publications: { id: string; url: string; bytes: string }[] = [];
  let pause = true;
  const manager = createExtensionWebviewBuildManager({
    listInstalledSources: async () => [row],
    reportBuildSuccess: async () => {
      revisions.set("test.prepared-install", crypto.randomUUID());
      if (pause) {
        pause = false;
        reporting.resolve();
        await release.promise;
      }
      return "reported";
    },
    reportBuildFailure: async () => "reported",
    reportPublication: async (_id, id) => {
      if (publications.at(-1)?.id !== id)
        publications.push({ id, url: metadataUrl(), bytes: readFileSync(module, "utf8") });
      return "reported";
    },
    webviewCacheRoot: cacheRoot,
  });
  let refresh: Promise<void> | undefined;
  try {
    await manager.adopt(source);
    const oldUrl = metadataUrl();
    writeFileSync(join(source, "main.ts"), 'console.log("published replacement");');
    refresh = manager.refresh(source);
    await reporting.promise;
    expect(metadataUrl()).toBe(oldUrl);
    expect(readFileSync(module, "utf8")).toContain("prepared UI");
    release.resolve();
    await refresh;
    expect(publications).toHaveLength(1);
    expect(publications[0]!.url).not.toBe(oldUrl);
    expect(publications[0]!.bytes).toContain("published replacement");
    await manager.refresh(source);
    expect(publications).toHaveLength(1);
    const acceptedUrl = metadataUrl();
    writeFileSync(join(source, "main.ts"), "const invalid = ;");
    await manager.refresh(source);
    expect(metadataUrl()).toBe(acceptedUrl);
    expect(readFileSync(module, "utf8")).toContain("published replacement");
    expect(publications).toHaveLength(1);
  } finally {
    release.resolve();
    await refresh;
    manager.dispose();
  }
});

test("serving repair corrects a stale publication marker even when the dist signature is current", async () => {
  const { root, source } = fixture();
  const installed = await installExtensionSource({ source, skipInstall: true });
  await acceptPreparedRevision(source, installed.preparedRevision!);
  const viewId = "test.prepared-install.view.page";
  const dist = join(root, "webviews", "installed", viewId, "dist");
  const manager = createExtensionWebviewBuildManager({
    listInstalledSources: async () => [
      { id: "installed", source_path: source, install_name: installed.installName, updated_at: "initial" },
    ],
    reportBuildFailure: async () => "reported",
    reportBuildSuccess: async () => "reported",
    webviewCacheRoot: join(root, "webviews"),
  });
  try {
    await manager.adopt(source);
    const expected = `prepared:${installed.preparedRevision!.webviews![viewId]!.id}`;
    expect(readFileSync(join(dist, "build-signature.txt"), "utf8")).toBe(expected);
    recordPublishedWebviewRevision(dist, "prepared:stale");
    await manager.ensure("installed", viewId);
    expect(readPublishedWebviewRevision(dist)).toBe(expected);
    expect((await readAcceptedRevision(source, legacyExtensionApi))?.id).toBe(installed.preparedRevision!.id);
  } finally {
    manager.dispose();
  }
});

test("publishes and serves release webview assets from the immutable revision", async () => {
  const { root, source } = fixture();
  const installed = await installExtensionSource({ source, skipInstall: true });
  const prepared = installed.preparedRevision!;
  const viewId = "test.prepared-install.view.page";
  const row = { id: "installed", source_path: source, install_name: installed.installName, updated_at: "initial" };
  const cacheRoot = join(root, "webviews");
  const dist = join(cacheRoot, row.id, viewId, "dist");
  const preparedOutput = prepared.webviews![viewId]!.distDir;
  writeFileSync(join(preparedOutput, "module.js"), "// prepared release");
  writeFileSync(join(preparedOutput, "module.css"), "p { color: red; }");
  const sourceSha256 = installed.sourceHash;
  const archive = await exportPreparedReleaseBundle(prepared, sourceSha256);
  const path = join(root, "runtime.tgz");
  await Bun.write(path, archive.bytes);
  const release = await importPreparedReleaseBundle(
    { path, descriptor: archive.descriptor, sourceSha256 },
    source,
    sourceSha256,
  );
  const artifact = release.webviews![viewId]!;
  mkdirSync(dist, { recursive: true });
  writeFileSync(join(dist, "module.js"), "// previous local build");
  writeFileSync(join(dist, "build-signature.txt"), "local-publication");
  recordPublishedWebviewRevision(dist, "local-publication");
  const manager = createExtensionWebviewBuildManager({
    listInstalledSources: async () => [row],
    reportBuildSuccess: async () => "reported",
    reportBuildFailure: async () => "reported",
    webviewCacheRoot: cacheRoot,
  });
  try {
    await acceptPreparedRevision(source, release);
    await manager.adopt(source);
    expect(readFileSync(join(dist, "module.js"), "utf8")).toBe("// previous local build");
    expect(existsSync(join(dist, "module.css"))).toBe(false);
    expect(readWebviewBuildSignature(dist)).toBeNull();
    const app = createApp({ cacheRoot, sourcePath: source, sources: [row] });
    const scope = { installedExtensionId: row.id, webviewId: viewId };
    const moduleUrl = webviewAccess.assetUrl(scope, "module.js");
    expect(await (await app.request(moduleUrl)).text()).toBe("// prepared release");
    const css = await app.request(webviewAccess.stylesheetUrl(scope));
    const expectedRevision = `prepared:${artifact.id}`;
    expect(css.status).toBe(307);
    expect(css.headers.get("location")).toBe(webviewAccess.assetUrl(scope, "module.css", expectedRevision));
    expect(await (await app.request(css.headers.get("location")!)).text()).toBe("p { color: red; }");
    expect(readPublishedWebviewRevision(dist)).toBe(expectedRevision);
    recordPublishedWebviewRevision(dist, "local-rebuild");
    expect(await (await app.request(moduleUrl)).text()).toBe("// previous local build");
    await manager.refresh(source);
    expect((await readAcceptedRevision(source, legacyExtensionApi))?.webviews?.[viewId]).toEqual(artifact);
    expect(await (await app.request(moduleUrl)).text()).toBe("// prepared release");

    writeFileSync(join(source, "main.ts"), 'console.log("edited release frontend");');
    await manager.refresh(source);
    expect((await readAcceptedRevision(source, legacyExtensionApi))?.webviews?.[viewId]?.distDir).not.toBe(
      artifact.distDir,
    );
    expect(await (await app.request(moduleUrl)).text()).toContain("edited release frontend");
  } finally {
    manager.dispose();
  }
});

const installedReleaseWithDependency = async () => {
  const { root, source } = fixture();
  const manifest = JSON.parse(readFileSync(join(source, "package.json"), "utf8"));
  manifest.dependencies = { "view-package": "1.0.0" };
  writeFileSync(join(source, "package.json"), JSON.stringify(manifest));
  writeFileSync(join(source, "main.ts"), 'import { value } from "view-package"; console.log(value);');
  const modules = join(source, "node_modules");
  const dependency = join(modules, "view-package");
  mkdirSync(dependency, { recursive: true });
  writeFileSync(join(dependency, "package.json"), JSON.stringify({ name: "view-package", main: "index.js" }));
  writeFileSync(join(dependency, "index.js"), 'export const value = "release dependency";');
  const installed = await installExtensionSource({ source, skipInstall: true });
  const sourceSha256 = installed.sourceHash;
  const archive = await exportPreparedReleaseBundle(installed.preparedRevision!, sourceSha256);
  const path = join(root, "runtime.tgz");
  await Bun.write(path, archive.bytes);
  rmSync(modules, { recursive: true });
  const release = await importPreparedReleaseBundle(
    { path, descriptor: archive.descriptor, sourceSha256 },
    source,
    sourceSha256,
    true,
  );
  await acceptPreparedRevision(source, release);
  return { root, source, release, dependency, installName: installed.installName };
};

test("a project dependency tree cannot force an unchanged release webview to rebuild", async () => {
  const { root, source, release, dependency, installName } = await installedReleaseWithDependency();
  const row = { id: "installed", source_path: source, install_name: installName, updated_at: "initial" };
  const failures: unknown[] = [];
  const manager = createExtensionWebviewBuildManager({
    listInstalledSources: async () => [row],
    reportBuildSuccess: async () => "reported",
    reportBuildFailure: async (_id, _view, error) => {
      failures.push(error);
      return "reported";
    },
    onError: (error) => failures.push(error),
    webviewCacheRoot: join(root, "webviews"),
  });
  try {
    await manager.adopt(source);
    const projectModules = join(root, "node_modules");
    mkdirSync(projectModules);
    await manager.refresh(source);
    expect(failures).toEqual([]);
    const projectPackage = join(projectModules, "view-package");
    mkdirSync(projectPackage);
    writeFileSync(join(projectPackage, "package.json"), JSON.stringify({ name: "view-package", main: "index.js" }));
    writeFileSync(join(projectPackage, "index.js"), 'export const value = "project dependency";');
    await manager.refresh(source);
    expect(failures).toEqual([]);
    expect((await readAcceptedRevision(source, legacyExtensionApi))?.webviews).toEqual(release.webviews);

    cpSync(projectPackage, dependency, { recursive: true });
    writeFileSync(join(dependency, "index.js"), 'export const value = "edited dependency";');
    await manager.refresh(source);
    expect(failures).toEqual([]);
    const view = (await readAcceptedRevision(source, legacyExtensionApi))!.webviews![
      "test.prepared-install.view.page"
    ]!;
    expect(readFileSync(join(view.distDir, "module.js"), "utf8")).toContain("edited dependency");

    rmSync(join(source, "node_modules"), { recursive: true });
    const restored = await checkCandidateSource(source);
    expect(restored.check.errorCount).toBe(0);
    expect(restored.loaded?.preparedRevision?.webviews).toEqual(release.webviews);
    await manager.refresh(source);
    expect(failures).toEqual([]);
    expect((await readAcceptedRevision(source, legacyExtensionApi))?.webviews).toEqual(release.webviews);
  } finally {
    manager.dispose();
  }
});

test("explicit reload validates an unchanged release without local packages but rejects a broken edit", async () => {
  const { source, release } = await installedReleaseWithDependency();
  const candidate = await checkCandidateSource(source);
  expect(candidate.check.diagnostics.filter((entry) => entry.severity === "error")).toEqual([]);
  expect(candidate.loaded?.preparedRevision?.webviews).toEqual(release.webviews);
  writeFileSync(join(source, "main.ts"), "export const broken = ;");
  const edited = await checkCandidateSource(source);
  expect(edited.check.diagnostics.map((entry) => entry.code)).toContain("extension_webview_build_failed");
  expect(edited.loaded).toBeNull();
});

test("disposing a manager retires overlapping frontend loading before it can report", async () => {
  const { root, source } = fixture();
  const installed = await installExtensionSource({ source, skipInstall: true });
  await acceptPreparedRevision(source, installed.preparedRevision!);
  const loaded = await loadExtensionSource(source, { preparedRevision: installed.preparedRevision });
  writeFileSync(join(source, "main.ts"), 'console.log("pending frontend");');
  const entered = Promise.withResolvers<void>();
  const secondLoaded = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const row = { id: "installed", install_name: installed.installName, source_path: source, updated_at: "initial" };
  const errors: unknown[] = [];
  const work: Promise<unknown>[] = [];
  let loads = 0;
  let reports = 0;
  const manager = createExtensionWebviewBuildManager({
    listInstalledSources: async () => [row],
    loadSource: async () => {
      if (++loads === 2) secondLoaded.resolve();
      return loaded;
    },
    reportBuildSuccess: async () => {
      reports++;
      entered.resolve();
      await release.promise;
      return "reported";
    },
    reportBuildFailure: async () => {
      reports++;
      return "reported";
    },
    onError: (error) => errors.push(error),
    webviewCacheRoot: join(root, "cache"),
  });
  try {
    work.push(manager.refresh(source));
    await entered.promise;
    work.push(manager.refresh(source));
    await secondLoaded.promise;
    await new Promise<void>((resolve) => setImmediate(resolve));
    manager.dispose();
    release.resolve();
    await Promise.all(work);
    expect(reports).toBe(1);
    expect(errors.every((error) => error instanceof Error && error.name === "AbortError")).toBe(true);
    expect((await readAcceptedRevision(source, legacyExtensionApi))?.webviews).toEqual(
      installed.preparedRevision!.webviews,
    );
  } finally {
    manager.dispose();
    release.resolve();
    await Promise.allSettled(work);
  }
});

test("installation retains validated webviews and activation reuses their exact output", async () => {
  const { root, source } = fixture();
  const installed = await installExtensionSource({ source, skipInstall: true });
  expect(installed.check.errorCount).toBe(0);
  const revision = installed.preparedRevision!;
  const viewId = "test.prepared-install.view.page";
  const artifact = revision.webviews![viewId]!;
  const before = statSync(join(artifact.distDir, "module.js")).mtimeMs;
  await acceptPreparedRevision(installed.targetPath, revision);
  const row = {
    id: "installed",
    source_path: installed.targetPath,
    install_name: installed.installName,
    source_hash: installed.sourceHash,
    updated_at: "first",
  };
  const manager = createExtensionWebviewBuildManager({
    listInstalledSources: async () => [row],
    webviewCacheRoot: join(root, "webviews"),
    reportBuildFailure: async (_id, _view, error) => {
      throw error;
    },
    reportBuildSuccess: async () => "reported",
  });
  try {
    await manager.adopt(installed.targetPath);
    expect(statSync(join(artifact.distDir, "module.js")).mtimeMs).toBe(before);
    const serving = join(root, "webviews", row.id, viewId, "dist", "module.js");
    expect(existsSync(serving)).toBe(true);
    expect(readFileSync(serving, "utf8")).toBe(readFileSync(join(artifact.distDir, "module.js"), "utf8"));
    await stopExtensionPreparation();
    expect((await readAcceptedRevision(installed.targetPath, legacyExtensionApi))?.id).toBe(revision.id);
    writeFileSync(join(installed.targetPath, "extension.ts"), "throw new Error('not adopted');");
    rmSync(serving);
    await manager.ensure(row.id, viewId);
    expect(readFileSync(serving, "utf8")).toBe(readFileSync(join(artifact.distDir, "module.js"), "utf8"));
    const cache = createExtensionSourceCache({});
    const cached = await cache.load({ source_path: installed.targetPath, source_kind: "local_path" });
    expect(cached?.diagnostics).toEqual([]);
    expect(await cached!.source.definition.commands![0].run({} as never, {})).toBe("accepted");
  } finally {
    manager.dispose();
  }
});

test("frontend edits persist through serving repair without adopting runtime edits", async () => {
  const { root, source } = fixture();
  const installed = await installExtensionSource({ source, skipInstall: true });
  await acceptPreparedRevision(installed.targetPath, installed.preparedRevision!);
  const row = {
    id: "live-frontend",
    source_path: installed.targetPath,
    install_name: installed.installName,
    source_hash: installed.sourceHash,
    updated_at: "initial",
  };
  const viewId = "test.prepared-install.view.page";
  const serving = join(root, "views", row.id, viewId, "dist", "module.js");
  const manager = createExtensionWebviewBuildManager({
    listInstalledSources: async () => [row],
    webviewCacheRoot: join(root, "views"),
    reportBuildFailure: async (_id, _view, error) => {
      throw error;
    },
    reportBuildSuccess: async () => "reported",
    onError: (error) => {
      throw error;
    },
  });
  try {
    await manager.ensure(row.id);
    let previous = installed.preparedRevision!.webviews![viewId]!.id;
    for (const revision of [1, 2]) {
      if (revision === 2) writeFileSync(join(row.source_path, "extension.ts"), 'throw new Error("unadopted runtime");');
      writeFileSync(join(row.source_path, "main.ts"), `console.log("frontend revision ${revision}");`);
      await manager.refresh(row.source_path);
      const accepted = (await readAcceptedRevision(row.source_path, legacyExtensionApi))!;
      expect(accepted.id).toBe(installed.preparedRevision!.id);
      expect(accepted.webviews![viewId]!.id).not.toBe(previous);
      expect(readFileSync(serving, "utf8")).toContain(`frontend revision ${revision}`);
      rmSync(serving);
      await manager.ensure(row.id, viewId);
      expect(readFileSync(serving, "utf8")).toContain(`frontend revision ${revision}`);
      previous = accepted.webviews![viewId]!.id;
    }
    const cache = createExtensionSourceCache({});
    const cached = await cache.load({ source_path: row.source_path, source_kind: "local_path" });
    expect(await cached!.source.definition.commands![0].run({} as never, {})).toBe("accepted");
  } finally {
    manager.dispose();
  }
});

test("accepting a runtime retires an earlier frontend snapshot at the same mutable key", async () => {
  const { root, source } = fixture();
  const installed = await installExtensionSource({ source, skipInstall: true });
  await acceptPreparedRevision(installed.targetPath, installed.preparedRevision!);
  const row = {
    id: "runtime-race",
    source_path: installed.targetPath,
    install_name: installed.installName,
    updated_at: "initial",
  };
  const reporting = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const errors: unknown[] = [];
  const manager = createExtensionWebviewBuildManager({
    listInstalledSources: async () => [row],
    webviewCacheRoot: join(root, "views"),
    reportBuildSuccess: async () => {
      reporting.resolve();
      await release.promise;
      return "reported";
    },
    reportBuildFailure: async () => "reported",
    onError: (error) => errors.push(error),
  });
  let refresh: Promise<void> | undefined;
  try {
    await manager.ensure(row.id);
    writeFileSync(join(row.source_path, "main.ts"), 'console.log("earlier frontend snapshot");');
    writeFileSync(join(row.source_path, "other.ts"), 'console.log("newly accepted frontend");');
    writeFileSync(
      join(row.source_path, "extension.ts"),
      readFileSync(join(row.source_path, "extension.ts"), "utf8")
        .replace('id: "page"', 'id: "other"')
        .replace('id: "page"', 'id: "other"')
        .replace('"./main.ts"', '"./other.ts"'),
    );
    const candidate = await checkCandidateSource(row.source_path);
    expect(candidate.check.errorCount).toBe(0);
    const accepted = candidate.loaded!.preparedRevision!;
    refresh = manager.refresh(row.source_path);
    await reporting.promise;
    await acceptPreparedRevision(row.source_path, accepted);
    release.resolve();
    await refresh;
    expect(errors).toEqual([]);
    expect((await readAcceptedRevision(row.source_path, legacyExtensionApi))?.id).toBe(accepted.id);
    expect((await readAcceptedRevision(row.source_path, legacyExtensionApi))?.webviews).toEqual(accepted.webviews);
    expect(
      readFileSync(join(root, "views", row.id, "test.prepared-install.view.other", "dist", "module.js"), "utf8"),
    ).toContain("newly accepted frontend");
    expect(
      readFileSync(join(root, "views", row.id, "test.prepared-install.view.page", "dist", "module.js"), "utf8"),
    ).not.toContain("earlier frontend snapshot");
  } finally {
    release.resolve();
    await refresh;
    manager.dispose();
  }
});

test("first use serves the accepted frontend while checking offline edits", async () => {
  const { root, source } = fixture();
  const installed = await installExtensionSource({ source, skipInstall: true });
  await acceptPreparedRevision(source, installed.preparedRevision!);
  const row = { id: "offline", source_path: source, install_name: installed.installName, updated_at: "initial" };
  const viewId = "test.prepared-install.view.page";
  const dist = join(root, "views", row.id, viewId, "dist", "module.js");
  const release = Promise.withResolvers<void>();
  const publication = Promise.withResolvers<void>();
  let successes = 0;
  const manager = createExtensionWebviewBuildManager({
    listInstalledSources: async () => [row],
    webviewCacheRoot: join(root, "views"),
    reportBuildFailure: async (_id, _view, error) => {
      throw error;
    },
    reportBuildSuccess: async () => {
      successes++;
      await release.promise;
      return "reported";
    },
    reportPublication: async () => {
      publication.resolve();
      return "reported";
    },
    onError: publication.reject,
  });
  try {
    writeFileSync(join(source, "main.ts"), 'console.log("offline edit");');
    await manager.refresh(source, "attachment");
    await manager.reconcile();
    await Promise.all([manager.ensure(row.id, viewId), manager.ensure(row.id, viewId)]);
    expect(readFileSync(dist, "utf8")).toContain("prepared UI");
    release.resolve();
    await publication.promise;
    expect(readFileSync(dist, "utf8")).toContain("offline edit");
    expect(successes).toBe(1);
  } finally {
    release.resolve();
    manager.dispose();
  }
});

test("registration reconciliation repairs accepted output without reinspecting unchanged sources", async () => {
  const { root, source } = fixture();
  const installed = await installExtensionSource({ source, skipInstall: true });
  await acceptPreparedRevision(installed.targetPath, installed.preparedRevision!);
  const row = {
    id: "registered",
    source_path: installed.targetPath,
    install_name: installed.installName,
    updated_at: "initial",
  };
  const serving = join(root, "views", row.id, "test.prepared-install.view.page", "dist", "module.js");
  const retired = join(root, "views", "uninstalled");
  mkdirSync(retired, { recursive: true });
  let inspections = 0;
  const manager = createExtensionWebviewBuildManager({
    listInstalledSources: async () => [row],
    loadSource: async () => {
      inspections++;
      throw new Error("Registration repair must reuse accepted metadata");
    },
    webviewCacheRoot: join(root, "views"),
    reportBuildFailure: async () => "reported",
    reportBuildSuccess: async () => "reported",
  });
  try {
    await manager.reconcile();
    expect(inspections).toBe(0);
    expect(readFileSync(serving, "utf8")).toContain("prepared UI");
    expect(existsSync(retired)).toBe(false);
    rmSync(serving);
    await manager.reconcile();
    expect(inspections).toBe(0);
    expect(readFileSync(serving, "utf8")).toContain("prepared UI");
  } finally {
    manager.dispose();
  }
});

test("a broken replacement preserves the previous prepared runtime and installed source", async () => {
  const { source } = fixture();
  const first = await installExtensionSource({ source, skipInstall: true });
  await acceptPreparedRevision(first.targetPath, first.preparedRevision!);
  const original = readFileSync(join(first.targetPath, "main.ts"), "utf8");
  writeFileSync(join(source, "main.ts"), "export const broken = ;");
  const error = await installExtensionSource({ source, skipInstall: true, force: true }).catch((error: Error) => error);
  expect(error).toBeInstanceOf(Error);
  expect((error as Error).message).toContain("cannot activate");
  expect(readFileSync(join(first.targetPath, "main.ts"), "utf8")).toBe(original);
  expect((await readAcceptedRevision(first.targetPath, legacyExtensionApi))?.id).toBe(first.preparedRevision!.id);
});

test("managed webviews retain dependencies that the runtime entry never imports", async () => {
  const { source } = fixture();
  const dependency = join(source, "node_modules", "webview-only");
  mkdirSync(dependency, { recursive: true });
  writeFileSync(
    join(dependency, "package.json"),
    JSON.stringify({ name: "webview-only", version: "1.0.0", main: "index.js" }),
  );
  writeFileSync(join(dependency, "index.js"), 'export const value = "frontend dependency";');
  const manifest = JSON.parse(readFileSync(join(source, "package.json"), "utf8"));
  manifest.dependencies = { "webview-only": "1.0.0" };
  writeFileSync(join(source, "package.json"), JSON.stringify(manifest));
  writeFileSync(join(source, "main.ts"), 'import { value } from "webview-only"; console.log(value);');
  const installed = await installExtensionSource({ source, skipInstall: true });
  const view = installed.preparedRevision!.webviews!["test.prepared-install.view.page"]!;
  expect(readFileSync(join(view.distDir, "module.js"), "utf8")).toContain("frontend dependency");
});

test("a retained replacement can roll back its source after activation fails", async () => {
  const { source } = fixture();
  const { activatePreparedInstall, settlePreparedInstall } = await import("./extension-install-transaction");
  const first = await installExtensionSource({ source, skipInstall: true });
  await acceptPreparedRevision(first.targetPath, first.preparedRevision!);
  const original = readFileSync(join(first.targetPath, "main.ts"), "utf8");
  writeFileSync(join(source, "main.ts"), 'console.log("replacement");');
  const next = await installExtensionSource({ source, skipInstall: true, force: true, retainBackup: true });
  await activatePreparedInstall(next.installation!);
  expect(readFileSync(join(next.targetPath, "main.ts"), "utf8")).toContain("replacement");
  await settlePreparedInstall(next.installation!, false);
  expect(readFileSync(join(first.targetPath, "main.ts"), "utf8")).toBe(original);
  expect((await readAcceptedRevision(first.targetPath, legacyExtensionApi))?.id).toBe(first.preparedRevision!.id);
});

test("an upgrade prepared before a newer version arrived cannot replace its files", async () => {
  const { source } = fixture();
  const { activatePreparedInstall, settlePreparedInstall } = await import("./extension-install-transaction");
  const first = await installExtensionSource({ source, skipInstall: true });
  const options = {
    source,
    skipInstall: true,
    force: true,
    retainBackup: true,
    upgradeFromVersion: first.metadata.version,
  };
  const staged = await installExtensionSource(options);
  const currentPath = join(first.targetPath, "package.json");
  const current = { ...JSON.parse(readFileSync(currentPath, "utf8")), version: "1.1.0-nightly.20261119040652" };
  writeFileSync(currentPath, JSON.stringify(current));
  try {
    const failure = await activatePreparedInstall(staged.installation!).then(
      () => null,
      (error: Error) => error.message,
    );
    expect(failure).toContain("Cannot downgrade extension");
    expect(JSON.parse(readFileSync(currentPath, "utf8"))).toEqual(current);
  } finally {
    await settlePreparedInstall(staged.installation!, false);
  }
});

test("keeps an edit written to the previous source during upgrade publication", async () => {
  const { source } = fixture();
  const { activatePreparedInstall, settlePreparedInstall } = await import("./extension-install-transaction");
  const base = `https://example.com/extension@${"a".repeat(40)}#extension`;
  const first = await installExtensionSource({
    source: "prepared-install",
    preparedSource: { path: source, ref: base },
    skipInstall: true,
  });
  writeFileSync(join(source, "main.ts"), 'console.log("new source");');
  const next = await installExtensionSource({
    source: "prepared-install",
    preparedSource: { path: source, ref: `https://example.com/extension@${"b".repeat(40)}#extension` },
    skipInstall: true,
    force: true,
    retainBackup: true,
    upgradeBase: { path: first.targetPath, ref: base },
  });

  const transaction = next.installation!;
  const { root } = JSON.parse(readFileSync(transaction.intentPath, "utf8"));
  await activatePreparedInstall(transaction);
  writeFileSync(join(root, ".previous", "main.ts"), "// edited while the upgrade was publishing");
  await settlePreparedInstall(transaction, true);

  expect(readFileSync(join(next.targetPath, "main.ts"), "utf8")).toContain("new source");
  const backup = join(
    dirname(dirname(next.targetPath)),
    ".extension-upgrade-recovery",
    `${basename(next.targetPath)}-${basename(transaction.intentPath, ".json")}`,
    "main.ts",
  );
  expect(readFileSync(backup, "utf8")).toContain("edited while the upgrade was publishing");
});

test("an older rollback cannot undo a newer committed install with identical bytes", async () => {
  const { source } = fixture();
  const { activatePreparedInstall, settlePreparedInstall } = await import("./extension-install-transaction");
  await installExtensionSource({ source, skipInstall: true });
  writeFileSync(join(source, "main.ts"), 'console.log("newer");');
  const older = await installExtensionSource({ source, skipInstall: true, force: true, retainBackup: true });
  await activatePreparedInstall(older.installation!);
  const newer = await installExtensionSource({ source, skipInstall: true, force: true, retainBackup: true });
  await activatePreparedInstall(newer.installation!);
  await settlePreparedInstall(newer.installation!, true);
  await settlePreparedInstall(older.installation!, false);
  expect(readFileSync(join(newer.targetPath, "main.ts"), "utf8")).toContain("newer");
});

test("worker shutdown restores an activated install whose revision was never accepted", async () => {
  const { source } = fixture();
  const { activatePreparedInstall } = await import("./extension-install-transaction");
  const first = await installExtensionSource({ source, skipInstall: true });
  await acceptPreparedRevision(first.targetPath, first.preparedRevision!);
  writeFileSync(join(source, "main.ts"), 'console.log("unaccepted");');
  const next = await installExtensionSource({ source, skipInstall: true, force: true, retainBackup: true });
  // Preparing the candidate leaves the working source untouched.
  expect(readFileSync(join(first.targetPath, "main.ts"), "utf8")).toContain("prepared UI");
  await activatePreparedInstall(next.installation!);
  await stopExtensionPreparation();
  expect(readFileSync(join(first.targetPath, "main.ts"), "utf8")).toContain("prepared UI");
  expect(existsSync(next.installation!.intentPath)).toBe(false);
});

test("adopting an asset-only revision updates callbacks that read immutable files", async () => {
  const { source } = fixture();
  writeFileSync(
    join(source, "extension.ts"),
    `import { readFileSync } from "node:fs"; export default { commands: [{ id: "value", ref: { kind: "command", id: "value" }, title: "Value", run: async () => readFileSync(new URL("./value.txt", import.meta.url), "utf8") }] };`,
  );
  writeFileSync(join(source, "value.txt"), "first");
  const first = await prepareExtensionRevision(source, { extensionApiMode: legacyExtensionApi });
  await acceptPreparedRevision(source, first);
  const cache = createExtensionSourceCache({});
  const row = { source_path: source, source_kind: "local_path" as const };
  const old = await cache.load(row);
  writeFileSync(join(source, "value.txt"), "second");
  const next = await prepareExtensionRevision(source, { extensionApiMode: legacyExtensionApi });
  await acceptPreparedRevision(source, next);
  cache.recheck(source);
  const current = await cache.load(row);
  expect(await old!.source.definition.commands![0].run({} as never, {})).toBe("first");
  expect(await current!.source.definition.commands![0].run({} as never, {})).toBe("second");
});

for (const failure of ["notification", "webview"] as const)
  testLocalServices(`a failed reload preserves the accepted revision after ${failure} failure`, async (store) => {
    const extensionApiMode = "state" in store ? recordsExtensionApi : legacyExtensionApi;
    const { source } = fixture(extensionApiMode);
    const { reloadInstalledSourceBySourcePath } = await import("../../services/extension-reload");
    const first = await installExtensionSource({ source, skipInstall: true, extensionApiMode });
    await acceptPreparedRevision(first.targetPath, first.preparedRevision!);
    const { sources } = store;
    await sources.register({
      install_name: first.installName,
      display_name: first.metadata.displayName,
      extension_id: first.metadata.id,
      manifest_json: first.manifest,
      source_path: first.targetPath,
      source_hash: first.sourceHash,
      source_kind: "local_path",
      source_ref: null,
      status: "loaded",
      version: "1.0.0",
    });
    writeFileSync(
      join(first.targetPath, "extension.ts"),
      readFileSync(join(first.targetPath, "extension.ts"), "utf8").replace('"accepted"', '"changed"'),
    );
    if (failure === "webview") writeFileSync(join(first.targetPath, "main.ts"), "export const broken = ;");
    let notifications = 0;
    const result = await reloadInstalledSourceBySourcePath(
      {
        extensionApiMode,
        installedExtensionSourcesService: sources,
        emitInstalledSource: () => {},
        notifyInstalledSourcesChanged: async () => {
          if (failure === "notification" && notifications++ === 0) throw new Error("cannot publish");
        },
      },
      first.targetPath,
    );
    expect(result.installedSource.status).toBe("error");
    expect(result.installedSource.source_hash).toBe(first.sourceHash);
    expect((await readAcceptedRevision(first.targetPath, extensionApiMode))?.id).toBe(first.preparedRevision!.id);
  });

test.each(["claimed", "backed-up"])("recovery restores an interrupted %s promotion", async (phase) => {
  const { source } = fixture();
  const first = await installExtensionSource({ source, skipInstall: true });
  await acceptPreparedRevision(first.targetPath, first.preparedRevision!);
  writeFileSync(join(source, "main.ts"), 'console.log("unaccepted");');
  const next = await installExtensionSource({ source, skipInstall: true, force: true, retainBackup: true });
  const intent = JSON.parse(readFileSync(next.installation!.intentPath, "utf8"));
  const ownerPath = join(process.env.PSTDIO_HOME!, ".extension-source-locks", "source.owner");
  const previousToken = readFileSync(ownerPath, "utf8");
  intent.owner.pid = 99999999;
  intent.ownership = { ownerPath, token: crypto.randomUUID(), previousToken };
  writeFileSync(next.installation!.intentPath, JSON.stringify(intent));
  writeFileSync(ownerPath, intent.ownership.token);
  if (phase === "backed-up") renameSync(next.targetPath, join(intent.root, ".previous"));
  await stopExtensionPreparation();
  expect(readFileSync(join(first.targetPath, "main.ts"), "utf8")).toContain("prepared UI");
  expect(readFileSync(ownerPath, "utf8")).toBe(previousToken);
  expect(existsSync(next.installation!.intentPath)).toBe(false);
});

test.each(["direct", "stylesheet"])("dependency CSS asset edits invalidate %s frontend imports", async (kind) => {
  const { source } = fixture();
  const dependency = join(source, "node_modules", "styled-dependency");
  mkdirSync(dependency, { recursive: true });
  writeFileSync(
    join(dependency, "package.json"),
    JSON.stringify({ name: "styled-dependency", version: "1.0.0", main: "index.js" }),
  );
  writeFileSync(join(dependency, "index.js"), "export const value = 1;");
  writeFileSync(join(dependency, "style.css"), 'body { background: url("./texture.svg"); }');
  writeFileSync(
    join(dependency, "texture.svg"),
    '<svg xmlns="http://www.w3.org/2000/svg"><path fill="red" d="M0 0h1v1z"/></svg>',
  );
  const manifest = JSON.parse(readFileSync(join(source, "package.json"), "utf8"));
  manifest.dependencies = { "styled-dependency": "1.0.0" };
  writeFileSync(join(source, "package.json"), JSON.stringify(manifest));
  writeFileSync(
    join(source, "main.ts"),
    kind === "direct" ? 'import "styled-dependency/style.css";' : 'import "./local.css";',
  );
  writeFileSync(join(source, "local.css"), '@import url("styled-dependency/style.css");');
  const first = await installExtensionSource({ source, skipInstall: true });
  writeFileSync(
    join(dependency, "texture.svg"),
    '<svg xmlns="http://www.w3.org/2000/svg"><path fill="blue" d="M0 0h1v1z"/></svg>',
  );
  const next = await installExtensionSource({ source, skipInstall: true, force: true });
  const view = "test.prepared-install.view.page";
  expect(next.preparedRevision!.webviews![view]!.id).not.toBe(first.preparedRevision!.webviews![view]!.id);
});

test("validated webviews complete a concurrent runtime-only adoption without allowing stale output", async () => {
  const { source } = fixture();
  const installed = await installExtensionSource({ source, skipInstall: true });
  const complete = installed.preparedRevision!;
  const runtimeOnly = { ...complete, webviews: undefined };
  await acceptPreparedRevision(installed.targetPath, runtimeOnly);
  await acceptPreparedRevision(installed.targetPath, complete, { expectedState: null });
  expect((await readAcceptedRevision(installed.targetPath, legacyExtensionApi))!.webviews).toEqual(complete.webviews);
  const rejected = await acceptPreparedRevision(installed.targetPath, runtimeOnly, { expectedState: null }).catch(
    (error: Error) => error,
  );
  expect(rejected).toBeInstanceOf(Error);
});

test.each([
  "react",
  "custom-jsx",
])("implicit %s JSX runtime edits invalidate reusable frontend output", async (name) => {
  const { source } = fixture();
  const dependency = join(source, "node_modules", name);
  mkdirSync(dependency, { recursive: true });
  writeFileSync(
    join(dependency, "package.json"),
    JSON.stringify({
      name,
      version: "1.0.0",
      exports: { ".": "./index.js", "./jsx-runtime": "./runtime.js" },
    }),
  );
  writeFileSync(join(dependency, "index.js"), "export const unrelated = true;");
  const writeRuntime = (value: string) =>
    writeFileSync(
      join(dependency, "runtime.js"),
      `export const jsx = () => ({value: ${JSON.stringify(value)}}); export const jsxs = jsx; export const Fragment = Symbol();`,
    );
  writeRuntime("red");
  const manifest = JSON.parse(readFileSync(join(source, "package.json"), "utf8"));
  manifest.dependencies = { [name]: "1.0.0" };
  writeFileSync(join(source, "package.json"), JSON.stringify(manifest));
  const entry = readFileSync(join(source, "extension.ts"), "utf8").replace("./main.ts", "./main.tsx");
  writeFileSync(join(source, "extension.ts"), entry);
  writeFileSync(
    join(source, "main.tsx"),
    `${name === "react" ? "" : `/** @jsxImportSource ${name} */`}\nconst node = <span/>; document.body.textContent = node.value;`,
  );
  const first = await installExtensionSource({ source, skipInstall: true });
  writeRuntime("blue");
  const next = await installExtensionSource({ source, skipInstall: true, force: true });
  const view = "test.prepared-install.view.page";
  expect(next.preparedRevision!.webviews![view]!.id).not.toBe(first.preparedRevision!.webviews![view]!.id);
});

test("one worker job prepares two default installs while either evaluation is waiting", async () => {
  const { source, root } = fixture();
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let attempts = 0;
  const gate = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch() {
      if (++attempts === 2) entered.resolve();
      await release.promise;
      return new Response("ready");
    },
  });
  const install = createExtensionInstallBatch(2);
  writeFileSync(join(source, "extension.ts"), `await fetch(${JSON.stringify(gate.url.href)}); export default {};`);
  // Identical content shares one evaluation, so the second install gets its own revision.
  const other = join(root, "other");
  cpSync(source, other, { recursive: true });
  writeFileSync(
    join(other, "extension.ts"),
    `await fetch(${JSON.stringify(gate.url.href)}); export default {}; // other`,
  );
  const prepared = Promise.all([
    install({ source, installName: "first", skipInstall: true }),
    install({ source: other, installName: "second", skipInstall: true }),
  ]);
  try {
    await entered.promise;
    release.resolve();
    const results = await prepared;
    expect(attempts).toBe(2);
    expect(results.every((result) => existsSync(join(result.targetPath, "package.json")))).toBe(true);
  } finally {
    release.resolve();
    await prepared.catch(() => {});
    await gate.stop(true);
  }
});

test.each([
  "preparation",
  "validation",
])("a paired install retains its successful source after sibling %s fails", async (phase) => {
  const { source, root } = fixture();
  const broken = join(root, "broken");
  cpSync(source, broken, { recursive: true });
  writeFileSync(join(broken, "extension.ts"), 'throw new Error("Broken sibling"); export default {};');
  const install = createExtensionInstallBatch(2);
  const results = await Promise.allSettled([
    install({ source, installName: "working", skipInstall: true }),
    install({
      source: phase === "preparation" ? "broken-fixture" : broken,
      installName: "broken",
      skipInstall: true,
      ...(phase === "preparation"
        ? {
            prepareNamedSource: async () => {
              throw new Error("Broken checkout");
            },
          }
        : {}),
    }),
  ]);
  expect(results[0]!.status).toBe("fulfilled");
  expect(results[1]!.status).toBe("rejected");
  expect(existsSync(join(root, "home/extensions/working/package.json"))).toBe(true);
});

test.each([
  "browser.js",
  "./browser",
  "./browser-dir",
])("browser target %s edits invalidate reusable frontend output", async (target) => {
  const { source } = fixture();
  const dependency = join(source, "node_modules", "browser-package");
  mkdirSync(dependency, { recursive: true });
  writeFileSync(
    join(dependency, "package.json"),
    JSON.stringify({ name: "browser-package", version: "1.0.0", main: "node.js", browser: target }),
  );
  writeFileSync(join(dependency, "node.js"), 'export const value = "node";');
  const browserEntry =
    target === "./browser-dir" ? join(dependency, "browser-dir/index.js") : join(dependency, "browser.js");
  mkdirSync(join(browserEntry, ".."), { recursive: true });
  writeFileSync(browserEntry, 'export const value = "red";');
  const manifest = JSON.parse(readFileSync(join(source, "package.json"), "utf8"));
  manifest.dependencies = { "browser-package": "1.0.0" };
  writeFileSync(join(source, "package.json"), JSON.stringify(manifest));
  writeFileSync(join(source, "main.ts"), 'import { value } from "browser-package"; console.log(value);');
  const first = await installExtensionSource({ source, skipInstall: true });
  writeFileSync(browserEntry, 'export const value = "blue";');
  const next = await installExtensionSource({ source, skipInstall: true, force: true });
  const view = "test.prepared-install.view.page";
  expect(next.preparedRevision!.webviews![view]!.id).not.toBe(first.preparedRevision!.webviews![view]!.id);
});

test("cancelled paired preparation recovers successful but undelivered retained installs", async () => {
  const { root, source } = fixture();
  const blocked = join(root, "blocked");
  cpSync(source, blocked, { recursive: true });
  writeFileSync(join(blocked, "extension.ts"), "await new Promise(() => {}); export default {};");
  const controller = new AbortController();
  const install = createExtensionInstallBatch(2);
  const results = Promise.allSettled([
    install({ source, installName: "first", skipInstall: true, retainBackup: true, signal: controller.signal }),
    install({
      source: blocked,
      installName: "blocked",
      skipInstall: true,
      retainBackup: true,
      signal: controller.signal,
    }),
  ]);
  const intents = join(root, "home/cache/extension-installations");
  while (!existsSync(intents) || !readdirSync(intents).some((name) => name.endsWith(".json"))) await Bun.sleep(10);
  const path = join(intents, readdirSync(intents).find((name) => name.endsWith(".json"))!);
  const stagedRoot = JSON.parse(readFileSync(path, "utf8")).root;
  controller.abort();
  expect((await results).every((result) => result.status === "rejected")).toBe(true);
  await installExtensionSource({ source, installName: "replacement-worker", skipInstall: true });
  expect(existsSync(path)).toBe(false);
  expect(existsSync(stagedRoot)).toBe(false);
});

test("local installation bypasses a shared named-source checkout resolver", async () => {
  const { source } = fixture();
  let resolved = false;
  const installed = await installExtensionSource({
    source,
    skipInstall: true,
    prepareNamedSource: async () => {
      resolved = true;
      throw new Error("The shared checkout only contains named catalog sources.");
    },
  });
  expect(installed.installName).toBe("source");
  expect(installed.check.errorCount).toBe(0);
  expect(resolved).toBe(false);
});

test("duplicate default targets adopt the last configured source once", async () => {
  const { root, source } = fixture();
  const other = join(root, "other");
  cpSync(source, other, { recursive: true });
  writeFileSync(join(other, "main.ts"), 'console.log("last default");');
  const { installDefaultExtensions } = await import("./default-extensions");
  const { assertPreparedInstallOwned, settlePreparedInstall } = await import("./extension-install-transaction");
  const registered: string[] = [];
  const result = await withBackgroundPreparation(() =>
    installDefaultExtensions({
      config: {
        defaultExtensions: [source, other].map((source) => ({
          source,
          installName: "same-target",
          force: true,
          skipInstall: true,
        })),
      },
      registerInstalledSources: async (sources) => {
        const scope = createPreparationScope();
        expect(scope.requested).toBe(true);
        scope.dispose();
        for (const installed of sources) {
          await assertPreparedInstallOwned(installed.installation!);
          registered.push(installed.targetPath);
          await settlePreparedInstall(installed.installation!, true);
        }
      },
    }),
  );
  expect(result).toHaveLength(1);
  expect(registered).toHaveLength(1);
  expect(readFileSync(join(result[0]!.targetPath, "main.ts"), "utf8")).toContain("last default");
});

test("delivered paired install handles survive preparation-worker replacement", async () => {
  const { source } = fixture();
  const install = createExtensionInstallBatch(2);
  const sources = await Promise.all(
    ["first", "second"].map((installName) => install({ source, installName, retainBackup: true, skipInstall: true })),
  );
  await stopExtensionPreparation(false);
  const { activatePreparedInstall, assertPreparedInstallOwned, settlePreparedInstall } = await import(
    "./extension-install-transaction"
  );
  for (const source of sources) {
    await activatePreparedInstall(source.installation!);
    await assertPreparedInstallOwned(source.installation!);
    await settlePreparedInstall(source.installation!, true);
    expect(existsSync(join(source.targetPath, "package.json"))).toBe(true);
  }
});

test("failed default registration preparation discards previously returned retained candidates", async () => {
  const { root, source } = fixture();
  const broken = join(root, "broken");
  cpSync(source, broken, { recursive: true });
  writeFileSync(join(broken, "extension.ts"), 'throw new Error("broken default"); export default {};');
  const { installDefaultExtensions } = await import("./default-extensions");
  const result = await installDefaultExtensions({
    config: {
      defaultExtensions: [source, broken].map((source, index) => ({
        source,
        installName: `default-${index}`,
        skipInstall: true,
      })),
    },
    registerInstalledSources: async () => {
      throw new Error("must not register a partial batch");
    },
  }).catch((error: Error) => error);
  expect(result).toBeInstanceOf(Error);
  const intents = join(root, "home/cache/extension-installations");
  expect(readdirSync(intents).filter((name) => name.endsWith(".json"))).toEqual([]);
});

test("default install pipeline fills a released slot while another source is blocked", async () => {
  const { root, source } = fixture();
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const gate = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const path = new URL(request.url).pathname;
      if (path === "/third") entered.resolve();
      if (path === "/first") await release.promise;
      return new Response("ready");
    },
  });
  const install = createExtensionInstallBatch(3);
  const prepared = Promise.all(
    ["first", "second", "third"].map((name) => {
      const path = join(root, name);
      cpSync(source, path, { recursive: true });
      writeFileSync(
        join(path, "extension.ts"),
        `await fetch(${JSON.stringify(new URL(name, gate.url).href)}); export default {};`,
      );
      return install({ source: path, installName: name, skipInstall: true });
    }),
  );
  try {
    await Promise.race([
      entered.promise,
      prepared.then(() => {
        throw new Error("The third source must start before releasing the first");
      }),
    ]);
    release.resolve();
    expect(await prepared).toHaveLength(3);
  } finally {
    release.resolve();
    await prepared.catch(() => {});
    await gate.stop(true);
  }
});

test("a frontend edited after inspection cannot publish under its earlier identity", async () => {
  const { source } = fixture();
  const input = {
    entryPath: join(source, "main.ts"),
    packagePath: source,
    packageName: "prepared-install",
    installName: "prepared-install",
  };
  const buildInputs = inspectManagedWebviewBuildInputs(input);
  writeFileSync(input.entryPath, 'console.log("changed after inspection");');
  await expectRejection(prepareWebviewArtifact({ ...input, buildInputs }, new AbortController().signal)).toThrow(
    "changed while preparing",
  );
});

test("accepted frontend batches preserve complete output through refresh and stale reporting", async () => {
  const { root, source } = fixture();
  for (const name of ["first-dep", "second-dep"]) {
    const dependency = join(source, "node_modules", name);
    mkdirSync(dependency, { recursive: true });
    writeFileSync(join(dependency, "package.json"), JSON.stringify({ name, version: "1.0.0", main: "index.js" }));
    writeFileSync(join(dependency, "index.js"), `export const value = ${JSON.stringify(name)};`);
  }
  const manifest = JSON.parse(readFileSync(join(source, "package.json"), "utf8"));
  manifest.dependencies = { "first-dep": "1.0.0", "second-dep": "1.0.0" };
  writeFileSync(join(source, "package.json"), JSON.stringify(manifest));
  writeFileSync(join(source, "main.ts"), 'import { value } from "first-dep"; console.log(value);');
  writeFileSync(join(source, "other.ts"), 'import { value } from "second-dep"; console.log(value);');
  const entry = readFileSync(join(source, "extension.ts"), "utf8").replace(
    "views: [",
    'views: [{ id: "other", ref: { kind: "view", id: "other" }, title: "Other", body: { kind: "webview", entry: { kind: "package-asset", path: "./other.ts", baseUrl: import.meta.url } } },',
  );
  writeFileSync(join(source, "extension.ts"), entry);
  const installed = await installExtensionSource({ source, skipInstall: true });
  const reporting = Promise.withResolvers<void>();
  const releaseReport = Promise.withResolvers<void>();
  let paused = false;
  let reports = 0;
  const errors: unknown[] = [];
  const failures: unknown[] = [];
  const manager = createExtensionWebviewBuildManager({
    onError: (error) => errors.push(error),
    listInstalledSources: async () => [
      {
        id: "initial",
        source_path: source,
        install_name: "prepared-install",
        source_hash: null,
        updated_at: "initial",
      },
    ],
    webviewCacheRoot: join(root, "views"),
    reportBuildSuccess: async () => {
      reports++;
      if (!paused) {
        paused = true;
        reporting.resolve();
        await releaseReport.promise;
      }
      return "reported";
    },
    reportBuildFailure: async (_id, _view, error) => {
      failures.push(error);
      return "reported";
    },
  });
  try {
    const earlier = manager.ensure("initial");
    await reporting.promise;
    await acceptPreparedRevision(
      source,
      await prepareExtensionRevision(source, { extensionApiMode: legacyExtensionApi }),
    );
    await manager.adopt(source);
    releaseReport.resolve();
    await earlier;
    expect((await readAcceptedRevision(source, legacyExtensionApi))!.webviews).toEqual(
      installed.preparedRevision!.webviews,
    );
    const completedReports = reports;
    await manager.refresh(source);
    expect((await readAcceptedRevision(source, legacyExtensionApi))!.webviews).toEqual(
      installed.preparedRevision!.webviews,
    );
    expect(reports).toBe(completedReports);
    writeFileSync(join(source, "node_modules", "first-dep", "index.js"), 'export const value = "changed frontend";');
    const expected = await prepareWebviewArtifacts(
      ["other.ts", "main.ts"].map((entry) => ({
        entryPath: join(source, entry),
        packagePath: source,
        packageName: "prepared-install",
        installName: "prepared-install",
      })),
      new AbortController().signal,
    );
    await manager.refresh(source);
    expect(errors).toEqual([]);
    expect((await readAcceptedRevision(source, legacyExtensionApi))!.webviews).toEqual({
      "test.prepared-install.view.other": { id: expected[0]!.id, distDir: expected[0]!.distDir },
      "test.prepared-install.view.page": { id: expected[1]!.id, distDir: expected[1]!.distDir },
    });
    const healthy = (await readAcceptedRevision(source, legacyExtensionApi))!.webviews;
    writeFileSync(join(source, "node_modules", "first-dep", "index.js"), "export const value = ;");
    writeFileSync(join(source, "node_modules", "second-dep", "index.js"), 'export const value = "partial update";');
    await manager.refresh(source);
    expect((await readAcceptedRevision(source, legacyExtensionApi))!.webviews).toEqual(healthy);
    expect(failures.length).toBeGreaterThan(0);
    expect(errors).toEqual([]);
    writeFileSync(join(source, "main.ts"), "throw new Error('unadopted');");
    rmSync(join(root, "views"), { recursive: true, force: true });
    await manager.ensure("initial", "test.prepared-install.view.page");
    expect(
      readFileSync(join(root, "views", "initial", "test.prepared-install.view.page", "dist", "module.js"), "utf8"),
    ).toContain("changed frontend");
  } finally {
    releaseReport.resolve();
    manager.dispose();
  }
});

test.each([
  "configuration",
  "alias",
  "missing alias",
])("release webviews follow changed external %s inputs", async (kind) => {
  const { root, source } = fixture();
  mkdirSync(join(root, "shared"));
  const config = join(root, "compiler.json");
  const compiler = { compilerOptions: { baseUrl: ".", paths: { "@shared/*": ["./shared/*"] } } };
  writeFileSync(config, JSON.stringify(compiler));
  writeFileSync(
    join(source, "tsconfig.json"),
    JSON.stringify(
      kind === "configuration"
        ? { extends: "../compiler.json" }
        : { compilerOptions: { baseUrl: root, paths: { "@shared/*": [join(root, "shared", "*")] } } },
    ),
  );
  const shared = join(root, "shared", "value.ts");
  writeFileSync(shared, 'export const value = "external one";');
  writeFileSync(
    join(source, "main.ts"),
    kind === "configuration"
      ? 'console.log("external one");'
      : 'import { value } from "@shared/value"; console.log(value);',
  );
  const installed = await installExtensionSource({ source, skipInstall: true });
  const archive = await exportPreparedReleaseBundle(installed.preparedRevision!, installed.sourceHash);
  const path = join(root, "runtime.tgz");
  await Bun.write(path, archive.bytes);
  const release = await importPreparedReleaseBundle(
    { path, descriptor: archive.descriptor, sourceSha256: installed.sourceHash },
    source,
    installed.sourceHash,
  );
  const viewId = "test.prepared-install.view.page";
  const artifact = release.webviews![viewId]!;
  const row = { id: "installed", source_path: source, install_name: installed.installName, updated_at: "initial" };
  const cacheRoot = join(root, "webviews");
  const failures: unknown[] = [];
  const manager = createExtensionWebviewBuildManager({
    listInstalledSources: async () => [row],
    reportBuildSuccess: async () => "reported",
    reportBuildFailure: async (_id, _view, error) => {
      failures.push(error);
      return "reported";
    },
    webviewCacheRoot: cacheRoot,
  });
  try {
    await acceptPreparedRevision(source, release);
    await manager.adopt(source);
    if (kind === "configuration")
      writeFileSync(config, JSON.stringify({ compilerOptions: { ...compiler.compilerOptions, jsx: "react" } }));
    else if (kind === "missing alias") rmSync(shared);
    else writeFileSync(shared, 'export const value = "external two";');
    await manager.refresh(source);
    const current = (await readAcceptedRevision(source, legacyExtensionApi))!.webviews![viewId]!;
    if (kind === "missing alias") {
      expect(failures).toHaveLength(1);
      expect(current).toEqual(artifact);
      return;
    }
    expect(current.id).not.toBe(artifact.id);
    const app = createApp({ cacheRoot, sourcePath: source, sources: [row] });
    const module = await (
      await app.request(webviewAccess.assetUrl({ installedExtensionId: row.id, webviewId: viewId }, "module.js"))
    ).text();
    expect(module).toContain(kind === "alias" ? "external two" : "external one");
  } finally {
    manager.dispose();
  }
});

testLocalServices(
  "restoring release source clears a persisted frontend failure after manager restart",
  async (store) => {
    const extensionApiMode = "state" in store ? recordsExtensionApi : legacyExtensionApi;
    const { root, source } = fixture(extensionApiMode);
    const original = readFileSync(join(source, "main.ts"), "utf8");
    const installed = await installExtensionSource({ source, skipInstall: true, extensionApiMode });
    const archive = await exportPreparedReleaseBundle(installed.preparedRevision!, installed.sourceHash);
    const path = join(root, "runtime.tgz");
    await Bun.write(path, archive.bytes);
    const release = await importPreparedReleaseBundle(
      { path, descriptor: archive.descriptor, sourceSha256: installed.sourceHash },
      source,
      installed.sourceHash,
      false,
      extensionApiMode,
    );
    const { sources } = store;
    const row = await sources.register({
      install_name: installed.installName,
      display_name: installed.metadata.displayName,
      extension_id: installed.metadata.id,
      manifest_json: installed.manifest,
      source_path: source,
      source_hash: installed.sourceHash,
      source_kind: "local_path",
      source_ref: null,
      status: "loaded",
      version: "1.0.0",
    });
    const rows = [row];
    const deps = {
      extensionApiMode,
      installedExtensionSourcesService: sources,
      emitInstalledSource: (next: unknown) => {
        Object.assign(rows[0]!, next);
      },
      notifyInstalledSourcesChanged: async () => {},
    };
    const createManager = () =>
      createExtensionWebviewBuildManager({
        extensionApiMode,
        listInstalledSources: sources.list,
        getInstalledSource: sources.get,
        reportBuildFailure: async (id, view, error, expected) =>
          (await reportWebviewBuildFailure(deps, id, view, error, expected)).status,
        reportBuildSuccess: async (id, view, expected) =>
          (await reportWebviewBuildSuccess(deps, id, view, expected)).status,
        webviewCacheRoot: join(root, "webviews"),
      });
    let manager = createManager();
    const viewId = "test.prepared-install.view.page";
    const artifact = release.webviews![viewId]!;
    const app = createApp({ extensionApiMode, cacheRoot: join(root, "webviews"), sourcePath: source, sources: rows });
    const url = webviewAccess.assetUrl({ installedExtensionId: row.id, webviewId: viewId }, "module.js");
    try {
      await acceptPreparedRevision(source, release);
      await manager.adopt(source);
      const healthy = (await sources.get(row.id))!.loaded_revision;
      await manager.refresh(source);
      expect((await sources.get(row.id))!.loaded_revision).toBe(healthy);
      writeFileSync(join(source, "main.ts"), "const invalid = ;");
      await manager.refresh(source);
      expect((await sources.get(row.id))!.last_error_json).toMatchObject({
        code: "extension_webview_build_failed",
        webviewId: viewId,
      });
      expect(await (await app.request(url)).text()).toContain("Extension webview build failed");
      manager.dispose();
      writeFileSync(join(source, "main.ts"), original);
      manager = createManager();
      await manager.refresh(source);
      expect((await sources.get(row.id))!.last_error_json).toBeNull();
      expect(await (await app.request(url)).text()).toContain("prepared UI");
      expect((await readAcceptedRevision(source, extensionApiMode))!.webviews![viewId]).toEqual(artifact);
      const recovered = (await sources.get(row.id))!.loaded_revision;
      await manager.refresh(source);
      expect((await sources.get(row.id))!.loaded_revision).toBe(recovered);
    } finally {
      manager.dispose();
    }
  },
);
