import { expect } from "bun:test";
import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { openSqliteDatabase } from "pst-db/sqlite";
import { readAcceptedRevision } from "pst-extensions";
import {
  packExtension,
  packExtensionReleaseBundle,
  type RegistryRelease,
  registrySourceRef,
} from "pst-extensions/distribution";
import { runExtensionPreparation } from "../features/extensions/extension-preparation";
import { fingerprintUpgradeWorkingTree } from "../features/extensions/extension-upgrade-working-tree";
import { installExtensionSource, toExtensionEnableInput } from "../features/extensions/install-extension-source";
import { syncInstalledExtensionsForProject } from "../features/extensions/installed-extension-sync";
import { verifiedOrigin } from "../features/extensions/process-environment/credential-scope";
import { publicExtensionVisibility } from "../features/extensions/project-extension-instance";
import { createTestHarnessRegistry } from "../features/harnesses/test-harness-registry";
import { expectRejection } from "../test-utils/expect-rejection";
import { folderProjectInput } from "../test-utils/folder-project-input";
import { type TestHome, testProjectHome } from "../test-utils/test-project-home";
import { createExtensionUpgradeService, type ExtensionService } from "./extension-upgrade-service";
import { createRegistryExtensionSource, type RegistryUpgradeSource } from "./registry-extension-source";

const fixture = async ({ root, home, open, mode }: TestHome) => {
  const [apiMajor, apiMinor] = mode.apiVersion.split(".").map(Number);
  const hostApi = `^${mode.apiVersion}`;
  const nextApi = `^${apiMajor}.${apiMinor + 1}.0`;
  const source = join(root, "source");
  await mkdir(source);
  const packages = new Map<string, Uint8Array>();
  const releases: RegistryRelease[] = [];
  const bundles = new Map<string, Uint8Array>();
  const publish = async (version: string, enginesPstdio = hostApi, broken = false, prebuilt = false) => {
    await writeFile(
      join(source, "package.json"),
      JSON.stringify({
        name: "notes",
        publisher: "pstdio",
        version,
        engines: { pstdio: enginesPstdio },
        main: "extension.ts",
      }),
    );
    await writeFile(
      join(source, "extension.ts"),
      broken
        ? 'throw new Error("Activation failed");'
        : `export default {commands:[{id:"version",ref:{kind:"command",id:"version"},title:"Version",cli:true,run(){return "${version}"}}]};`,
    );
    const packed = await packExtension(source);
    packages.set(version, packed.bytes);
    const release: RegistryRelease = {
      id: "pstdio.notes",
      version,
      enginesPstdio,
      sha256: packed.sha256,
      withdrawn: false,
    };
    if (prebuilt) {
      const bundle = await packExtensionReleaseBundle(
        { extensionId: release.id, version, sourceSha256: packed.sha256, webviews: [] },
        { "runtime.mjs": await readFile(join(source, "extension.ts")) },
        mode,
      );
      release.bundles = [bundle.descriptor];
      bundles.set(bundle.descriptor.sha256, bundle.bytes);
    }
    releases.push(release);
    return release;
  };
  const requests: string[] = [];
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: (request) => {
      const path = new URL(request.url).pathname;
      requests.push(path);
      if (path === "/api/catalog")
        return Response.json({
          items: [{ id: "pstdio.notes", displayName: "Notes", description: "" }],
          nextCursor: null,
        });
      if (path === "/api/pstdio/notes/versions") return Response.json({ versions: releases });
      const bundleId = /\/bundles\/([a-f0-9]{64})$/.exec(path)?.[1];
      if (bundleId) {
        const bytes = bundles.get(bundleId);
        return bytes ? new Response(new Uint8Array(bytes)) : new Response("Not found", { status: 404 });
      }
      const version = /^\/api\/pstdio\/notes\/([^/]+)\/file$/.exec(path)?.[1];
      const bytes = version ? packages.get(version) : null;
      return bytes ? new Response(new Uint8Array(bytes)) : new Response("Not found", { status: 404 });
    },
  });

  const registry = createRegistryExtensionSource({
    extensionApiMode: mode,
    release: { source: "registry", ref: `psx:${server.url.origin}` },
  });
  const options = {
    extensionApiMode: mode,
    env: { PSTDIO_HOME: home },
    skipInstall: true,
    installName: "notes",
    force: true,
  };
  const first = async () => {
    await publish("0.45.1");
    const installed = await installExtensionSource({
      ...options,
      source: "pstdio.notes",
      registrySource: { id: "pstdio.notes", url: server.url.origin },
    });
    return {
      installed,
      recorded: {
        extension_id: "pstdio.notes",
        source_kind: "registry",
        source_ref: installed.source.ref!,
        version: "0.45.1",
      },
    };
  };
  const upgradeService = (recorded: RegistryUpgradeSource) => {
    const old = {
      ...recorded,
      install_name: "notes",
      extension_id: "pstdio.notes",
      source_path: join(home, "extensions", "notes"),
      // Model a Reload that adopted the current disk contents.
      source_hash: fingerprintUpgradeWorkingTree(join(home, "extensions", "notes")),
    };
    return createExtensionUpgradeService({
      extensionApiMode: mode,
      home: options.env.PSTDIO_HOME,
      release: { source: "registry", ref: `psx:${server.url.origin}` },
      workspaceService: { getDefault: async () => null },
      extensionService: {
        getProjectExtensionInstance: async () => ({
          instance: { id: "test-instance", enabled: true },
          installedSource: old,
        }),
        assertInstalledSourceChoice: async () => {},
        registerInstalledSource: async (source: Parameters<ExtensionService["registerInstalledSource"]>[0]) => ({
          ...old,
          version: source.version,
          source_path: source.sourcePath,
          source_ref: source.sourceRef,
          source_kind: source.sourceKind,
        }),
      } as unknown as ExtensionService,
      installExtensionSource: (input) =>
        installExtensionSource({
          ...options,
          ...input,
          retainBackup: input.installName?.startsWith("review-validation-") ?? false,
        }),
    });
  };
  const upgrade = async (recorded: RegistryUpgradeSource) =>
    (await upgradeService(recorded).upgrade("test-project", "test-instance"))!.installedSource;
  return {
    home,
    mode,
    open,
    hostApi,
    nextApi,
    root,
    registry,
    options,
    first,
    publish,
    server,
    requests,
    upgrade,
    upgradeService,
  };
};

type Registry = Awaited<ReturnType<typeof fixture>>;
const testRegistry = (name: string, run: (f: Registry) => Promise<void>) =>
  testProjectHome(name, async (home) => {
    const f = await fixture(home);
    try {
      await run(f);
    } finally {
      await f.server.stop(true);
    }
  });

testRegistry(
  "recognizes the historical package ID on the host registry and preserves it for registry requests",
  async ({ registry, requests, server }) => {
    const source = {
      extension_id: "pstdio.notes",
      source_kind: "registry",
      source_ref: registrySourceRef({ registry: server.url.origin, id: "pstdio.pstdio-notes", version: "0.45.1" }),
    };

    expect(await registry.canUpgrade({ ...source, extension_id: "pstdio.planner" })).toBe(false);
    await registry.canUpgrade(source);
    expect(requests).toEqual(["/api/pstdio/pstdio-notes/versions"]);
  },
);

testRegistry("upgrades the extension on an unchanged host to its newest compatible release", async (f) => {
  const { installed, recorded } = await f.first();
  expect(toExtensionEnableInput(installed).sourceKind).toBe("registry");
  await f.publish("0.45.2");
  await f.publish("0.46.0", f.nextApi);
  expect(await f.registry.canUpgrade(recorded)).toBe(true);
  f.requests.length = 0;
  const upgraded = await f.upgrade(recorded);
  expect(f.requests).toEqual(["/api/pstdio/notes/versions", "/api/pstdio/notes/0.45.2/file"]);
  expect(upgraded.version).toBe("0.45.2");
  expect(await readFile(join(upgraded.source_path, "extension.ts"), "utf8")).toContain('return "0.45.2"');
});
testRegistry("refuses a modified download and preserves the working files", async (f) => {
  const { installed, recorded } = await f.first();
  const before = await readFile(join(installed.targetPath, "extension.ts"), "utf8");
  const release = await f.publish("0.45.2");
  release.sha256 = "0".repeat(64);
  await expectRejection(f.upgrade(recorded)).toThrow("SHA-256");
  expect(await readFile(join(installed.targetPath, "extension.ts"), "utf8")).toBe(before);
});
testRegistry(
  "keeps the installed extension when the candidate cannot load or the registry is unavailable",
  async (f) => {
    const { installed, recorded } = await f.first();
    const before = await readFile(join(installed.targetPath, "extension.ts"), "utf8");
    await f.publish("0.45.2", f.hostApi, true);
    await expectRejection(f.upgrade(recorded)).toThrow();
    expect(await readFile(join(installed.targetPath, "extension.ts"), "utf8")).toBe(before);
    await f.server.stop(true);
    await expectRejection(f.upgrade(recorded)).toThrow("unreachable");
    expect(await readFile(join(installed.targetPath, "extension.ts"), "utf8")).toBe(before);
  },
);

testRegistry("preserves local edits even after they are reflected in the installed source record", async (f) => {
  const { installed, recorded } = await f.first();
  const file = join(installed.targetPath, "extension.ts");
  const edited = "export default {}; // local edit";
  await writeFile(file, edited);
  await f.publish("0.45.2");
  f.requests.length = 0;

  await expectRejection(f.upgrade(recorded)).toThrow("has local changes");
  expect(f.requests).toEqual(["/api/pstdio/notes/versions"]);
  expect(await readFile(file, "utf8")).toBe(edited);
});

testRegistry("recovers a missing baseline from the exact version recorded at install", async (f) => {
  const { recorded } = await f.first();
  await rm(join(f.home, "cache", "extension-upgrade-baselines"), { recursive: true, force: true });
  await f.publish("0.45.2");
  f.requests.length = 0;

  const upgraded = await f.upgrade(recorded);
  expect(upgraded.version).toBe("0.45.2");
  expect(f.requests.filter((path) => path.endsWith("/file"))).toEqual([
    "/api/pstdio/notes/0.45.1/file",
    "/api/pstdio/notes/0.45.2/file",
  ]);
});

testRegistry("upgrades with a verified release bundle and leaves the matching editable source installed", async (f) => {
  const { recorded } = await f.first();
  const release = await f.publish("0.45.2", f.hostApi, false, true);
  f.requests.length = 0;

  const upgraded = await f.upgrade(recorded);
  expect(upgraded.version).toBe("0.45.2");
  expect(f.requests).toContain(`/api/pstdio/notes/0.45.2/bundles/${release.bundles![0]!.sha256}`);
  expect(await readFile(join(upgraded.source_path, "extension.ts"), "utf8")).toContain('return "0.45.2"');
  const cache = join(f.home, "cache", "extension-revisions", "revisions");
  const bundledRuntimes = [...new Bun.Glob("**/.pstdio-release-runtime.mjs").scanSync(cache)];
  expect(bundledRuntimes).toHaveLength(1);
});

testRegistry("reviews an overlapping edit against the original release and applies user-approved text", async (f) => {
  const { installed, recorded } = await f.first();
  const path = join(installed.targetPath, "extension.ts");
  const original = await readFile(path, "utf8");
  const local = original.replace('title:"Version"', 'title:"My version command"');
  await writeFile(path, local);
  const manifest = join(installed.targetPath, "package.json");
  await writeFile(manifest, JSON.stringify({ ...(await Bun.file(manifest).json()), description: "Local description" }));
  await writeFile(join(installed.targetPath, "local-notes.txt"), "local notes");
  await f.publish("0.45.2");
  const service = f.upgradeService(recorded);
  const { reviews } = service;
  const review = (await reviews.beginReview("test-project", "test-instance"))!;
  expect(review.hasOriginal).toBe(true);
  expect(review.changes).toContainEqual({
    path: "extension.ts",
    status: "conflict",
    localKind: "file",
    incomingKind: "file",
  });
  expect(await reviews.readReview("a-different-project", "test-instance", review.id)).toBeNull();
  const difference = (await reviews.readReviewFile("test-project", "test-instance", review.id, "extension.ts"))!;
  expect(difference.base).toBe(original);
  expect(difference.local).toBe(local);
  expect(difference.incoming).toContain('return "0.45.2"');
  await expectRejection(
    reviews.applyReview("test-project", "test-instance", review.id, [], { revision: review.revision }),
  ).toThrow("Resolve every conflict");
  expect(await readFile(path, "utf8")).toBe(local);
  const text = difference.incoming!.replace('title:"Version"', 'title:"My version command"');
  const choices = [
    { path: "extension.ts", kind: "text" as const, text },
    { path: "package.json", kind: "incoming" as const },
  ];
  const saved = (await reviews.saveReview("test-project", "test-instance", review.id, review.revision, choices))!;
  const resumed = await f.upgradeService(recorded).reviews.beginReview("test-project", "test-instance");
  expect(resumed).toMatchObject({ id: saved.id, revision: saved.revision, resolutions: choices });
  await expectRejection(reviews.saveReview("test-project", "test-instance", review.id, review.revision, [])).toThrow(
    "Another view saved resolutions",
  );
  await expectRejection(reviews.cancelReview("test-project", "test-instance", review.id, review.revision)).toThrow(
    "Another view saved resolutions",
  );
  expect(await reviews.readReview("test-project", "test-instance", review.id)).toMatchObject({
    revision: saved.revision,
    resolutions: choices,
  });
  await expectRejection(
    reviews.applyReview("test-project", "test-instance", review.id, choices, { revision: review.revision }),
  ).toThrow("Another view saved resolutions");

  await writeFile(path, `${local}\n// A later edit`);
  await expect(
    reviews.applyReview("test-project", "test-instance", review.id, choices, { revision: saved.revision }),
  ).rejects.toMatchObject({ changedPaths: ["extension.ts"] });
  expect(await readFile(path, "utf8")).toContain("A later edit");
  expect(await reviews.beginReview("test-project", "test-instance")).toMatchObject({
    id: review.id,
    revision: saved.revision,
    resolutions: choices,
    changedPaths: ["extension.ts"],
  });
  await f.publish("0.45.3");
  f.requests.length = 0;
  const refreshed = await reviews.refreshReview("test-project", "test-instance", review.id, saved.revision);
  expect(refreshed).toMatchObject({
    id: review.id,
    incomingVersion: "0.45.2",
    resolutions: [choices[1]],
    previousResolutions: [choices[0]],
  });
  expect(refreshed?.revision).not.toBe(saved.revision);
  expect(refreshed?.changedPaths).toBeUndefined();
  expect(f.requests).toEqual([]);
  expect(await reviews.readReviewFile("test-project", "test-instance", review.id, "extension.ts")).toMatchObject({
    local: `${local}\n// A later edit`,
    incoming: difference.incoming,
  });
  const resumedRefresh = await f.upgradeService(recorded).reviews.beginReview("test-project", "test-instance");
  expect(resumedRefresh).toEqual(refreshed);
  await expect(
    reviews.applyReview("test-project", "test-instance", review.id, choices, { revision: saved.revision }),
  ).rejects.toThrow("Another view");
  const merged = `${text}\n// A later edit`;
  const updatedChoices = [{ path: "extension.ts", kind: "text" as const, text: merged }, choices[1]!];
  expect(
    await reviews.validateReview("test-project", "test-instance", review.id, refreshed!.revision, updatedChoices),
  ).toEqual({
    valid: true,
    revision: refreshed!.revision,
  });
  expect(await readFile(path, "utf8")).toBe(`${local}\n// A later edit`);
  const applied = await reviews.applyReview("test-project", "test-instance", review.id, updatedChoices, {
    revision: refreshed!.revision,
  });
  expect(applied?.installedSource.version).toBe("0.45.2");
  expect(await reviews.readReview("test-project", "test-instance", review.id)).toBeNull();
  expect(await readFile(path, "utf8")).toBe(merged);
  expect(await readFile(join(installed.targetPath, "local-notes.txt"), "utf8")).toBe("local notes");
  expect(applied!.installedSource.source_kind).toBe("local_path");
  expect(publicExtensionVisibility("pstdio.notes", applied!.installedSource.source_ref)).toBe("unknown");
  expect(await f.registry.canUpgrade(applied!.installedSource)).toBe(false);
  await expectRejection(f.upgrade(applied!.installedSource)).toThrow("local changes");
  const next = await f.upgradeService(applied!.installedSource).reviews.beginReview("test-project", "test-instance");
  expect(next?.hasOriginal).toBe(true);
  expect(await readFile(path, "utf8")).toBe(merged);
});

testRegistry("explicitly replaces a conflicting managed copy with the incoming release", async (f) => {
  const { installed, recorded } = await f.first();
  const entry = join(installed.targetPath, "extension.ts");
  await writeFile(entry, (await readFile(entry, "utf8")).replace('title:"Version"', 'title:"My version"'));
  await writeFile(join(installed.targetPath, "local-only.txt"), "local notes");
  await f.publish("0.45.2");
  const { reviews } = f.upgradeService(recorded);
  const review = (await reviews.beginReview("test-project", "test-instance"))!;
  const applied = await reviews.applyReview("test-project", "test-instance", review.id, [], {
    revision: review.revision,
    usePublished: true,
  });
  expect(applied?.installedSource.version).toBe("0.45.2");
  expect(applied?.installedSource.source_kind).toBe("registry");
  expect(await readFile(entry, "utf8")).toContain('title:"Version"');
  expect(await Bun.file(join(installed.targetPath, "local-only.txt")).exists()).toBe(false);
});

testRegistry("prefetches source and runtime without installing, then reuses the exact verified pair", async (f) => {
  const { installed, recorded } = await f.first();
  const release = await f.publish("0.45.2", f.hostApi, false, true);
  await runExtensionPreparation(
    "release.prefetch",
    { url: f.server.url.origin, id: release.id, release, extensionApiMode: f.mode },
    { home: f.options.env.PSTDIO_HOME, priority: "background" },
  );
  expect(await readFile(join(installed.targetPath, "extension.ts"), "utf8")).toContain('return "0.45.1"');
  f.requests.length = 0;
  const upgraded = await f.upgrade(recorded);
  expect(upgraded.version).toBe("0.45.2");
  expect(f.requests).toEqual(["/api/pstdio/notes/versions"]);
  expect(await readFile(join(upgraded.source_path, "extension.ts"), "utf8")).toContain('return "0.45.2"');
});

const switchFixture = async (f: Registry) => {
  if (f.mode.storage === "records") openSqliteDatabase({ home: f.home, experimental: true }).close();
  const { installed } = await f.first();
  await f.publish("0.45.2");
  const localPath = join(f.root, "edited-local");
  await cp(installed.targetPath, localPath, { recursive: true });
  await mkdir(join(localPath, ".git"));
  const localNote = join(localPath, "notes.txt");
  await writeFile(localNote, "local only");
  const handle = await f.open({
    release: { source: "registry", ref: `psx:${f.server.url.origin}` },
    harnessRegistry: createTestHarnessRegistry([]),
  });

  const post = (path: string, input: unknown) =>
    handle.app.request(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    });
  const create = async (name: string) => {
    const response = await post("/v1/projects", folderProjectInput({ name }));
    expect(response.status).toBe(201);
    return ((await response.json()) as { id: string }).id;
  };
  const service = handle.deps.extensionService;
  const register = async (projectId: string) =>
    service.enableInstalledSourceForProject({
      ...toExtensionEnableInput(installed),
      projectId,
      installName: "edited-local",
      sourceKind: "local_path",
      sourcePath: localPath,
      sourceRef: null,
      preparedRevision: undefined,
    });
  return { f, service, create, register, post, localNote, handle };
};

const testSwitch = (
  name: string,
  run: (input: Awaited<ReturnType<typeof switchFixture>>) => Promise<void>,
  timeout?: number,
) =>
  testProjectHome(
    name,
    async (home) => {
      const previous = process.env.PSTDIO_LOG_TARGETS;
      // The preparation workers share the host log file. Avoid holding its lock during shutdown.
      process.env.PSTDIO_LOG_TARGETS = "stdout";
      try {
        const f = await fixture(home);
        try {
          const input = await switchFixture(f);
          try {
            await run(input);
          } finally {
            await input.handle.close();
          }
        } finally {
          await f.server.stop(true);
        }
      } finally {
        if (previous === undefined) delete process.env.PSTDIO_LOG_TARGETS;
        else process.env.PSTDIO_LOG_TARGETS = previous;
      }
    },
    timeout,
  );

testSwitch(
  "switches one project to a separate published provider and preserves the local folder and its other users",
  async ({ service, create, register, post, localNote, handle }) => {
    const primary = await create("primary");
    const secondary = await create("secondary");
    const local = await register(primary);
    const other = await register(secondary);
    const reviewPath = `/v1/projects/${primary}/extensions/${local.instance.id}/upgrade-review`;
    const prepared = await post(reviewPath, { action: "begin" });
    expect(prepared.status).toBe(200);
    const { review } = (await prepared.json()) as {
      review: {
        id: string;
        revision: string;
        changes: Array<{ path: string; status: string }>;
        separateLocalProvider: boolean;
      };
    };
    expect(review.separateLocalProvider).toBe(true);
    const anchor = { type: "extension-upgrade-review", id: review.id, extensionId: "pstdio", role: "context" as const };
    await expectRejection(
      handle.deps.sessionService.create({
        project_id: secondary,
        title: "Foreign review",
        agent: "test",
        anchors: [anchor],
      }),
    ).toThrow("Resource belongs to another project");
    const usePublished = {
      action: "apply",
      id: review.id,
      revision: review.revision,
      resolutions: [],
      usePublished: true,
    };
    await writeFile(localNote, "edited during review");
    const stale = await post(reviewPath, usePublished);
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({ details: { changedPaths: ["notes.txt"] } });
    expect(await readFile(localNote, "utf8")).toBe("edited during review");
    const refreshedResponse = await post(reviewPath, { action: "refresh", id: review.id, revision: review.revision });
    expect(refreshedResponse.status).toBe(200);
    const { review: refreshed } = (await refreshedResponse.json()) as { review: typeof review };
    expect(refreshed.revision).not.toBe(review.revision);
    const obsoleteRead = await post(reviewPath, {
      action: "file",
      id: review.id,
      path: "notes.txt",
      revision: review.revision,
    });
    expect(obsoleteRead.status).toBe(409);
    const validated = await post(reviewPath, {
      action: "validate",
      id: review.id,
      revision: refreshed.revision,
      resolutions: refreshed.changes
        .filter(({ status }) => status === "conflict")
        .map(({ path }) => ({ path, kind: path === "notes.txt" ? "local" : "incoming" })),
    });
    expect(await validated.json()).toMatchObject({ action: "validate", valid: true });
    expect((await service.getProjectExtensionInstance(primary, local.instance.id))?.instance.enabled).toBe(true);
    expect(
      (await post(reviewPath, { action: "apply", id: review.id, resolutions: [], usePublished: true })).status,
    ).toBe(400);
    const applied = await post(reviewPath, { ...usePublished, revision: refreshed.revision });
    expect(await applied.json()).toMatchObject({
      upgrade: { changed: true, extension: { version: "0.45.2", enabled: true } },
    });
    expect((await service.getProjectExtensionInstance(primary, local.instance.id))?.instance.enabled).toBe(false);
    expect((await service.getProjectExtensionInstance(secondary, other.instance.id))?.instance.enabled).toBe(true);
    expect(await readFile(localNote, "utf8")).toBe("edited during review");
  },
);

testSwitch(
  "reuses verified published copies and protects edits and other projects when switching back",
  async ({ f, service, create, register, post, localNote }) => {
    const primary = await create("primary");
    const local = await register(primary);
    const reviewPath = `/v1/projects/${primary}/extensions/${local.instance.id}/upgrade-review`;
    const published = async () => {
      const records = await service.listProjectExtensionInstances(primary);
      return records.find(({ instance }) => instance.enabled)!.installedSource;
    };
    const switchBack = async () => {
      await service.setProjectExtensionEnabled(local.instance.id, true);
      const begin = await post(reviewPath, { action: "begin" });
      const { review: next } = (await begin.json()) as { review: { id: string; revision: string } };
      const result = await post(reviewPath, {
        action: "apply",
        usePublished: true,
        resolutions: [],
        id: next.id,
        revision: next.revision,
      });
      expect(await result.json()).toMatchObject({ upgrade: { changed: true, extension: { enabled: true } } });
      return published();
    };
    // Discovery attaches global folders to every project. Keep the in-place upgrade private.
    const first = await switchBack();
    expect(await verifiedOrigin(first, f.server.url.origin, f.mode)).toBeDefined();
    const folders = () => readdir(join(f.options.env.PSTDIO_HOME, "extensions"));
    const initial = await folders();
    expect((await switchBack()).id).toBe(first.id);
    expect(await folders()).toEqual(initial);
    await f.publish("0.45.3");
    const updated = await switchBack();
    expect(updated).toMatchObject({ id: first.id, version: "0.45.3" });
    expect(await verifiedOrigin(updated, f.server.url.origin, f.mode)).toBeDefined();
    expect(await folders()).toEqual(initial);

    const note = join(first.source_path, "personal.txt");
    await writeFile(note, "keep this edit");
    const replacement = await switchBack();
    expect(replacement.id).not.toBe(first.id);
    expect(await readFile(note, "utf8")).toBe("keep this edit");
    expect((await switchBack()).id).toBe(replacement.id);
    const secondary = await create("secondary");
    const shared = await service.attachRegisteredSourceForProject({
      projectId: secondary,
      installedSourceId: replacement.id,
    });
    await service.setProjectExtensionEnabled(shared!.instance.id, true);
    expect((await switchBack()).id).toBe(replacement.id);
    await f.publish("0.45.4");
    const next = await switchBack();
    expect(next.id).not.toBe(replacement.id);
    expect(next.version).toBe("0.45.4");
    expect(await service.getProjectExtensionInstance(secondary, shared!.instance.id)).toMatchObject({
      instance: { enabled: true },
      installedSource: { version: "0.45.3" },
    });
    expect(await readFile(join(replacement.source_path, "extension.ts"), "utf8")).toContain("0.45.3");
    expect(await readFile(note, "utf8")).toBe("keep this edit");
    await f.publish("0.45.5", f.hostApi, false, true);
    const bundled = await installExtensionSource({
      ...f.options,
      source: "pstdio.notes",
      registrySource: { id: "pstdio.notes", url: f.server.url.origin },
    });
    const registered = await service.enableInstalledSourceForProject({
      projectId: primary,
      installName: bundled.installName,
      ...toExtensionEnableInput(bundled),
    });
    const accepted = await readAcceptedRevision(bundled.targetPath, f.mode);
    expect(accepted?.prebuiltRelease).toBe(true);
    expect((await switchBack()).id).toBe(registered.installedSource.id);
    expect((await readAcceptedRevision(bundled.targetPath, f.mode))?.id).toBe(accepted!.id);
    const active = await published();
    const failure = await service.reportWebviewBuildFailure(active.id, "example.view", new Error("Build failed"), {
      updatedAt: active.updated_at,
      sourceHash: active.source_hash,
      sourcePath: active.source_path,
    });
    expect(failure.status).toBe("reported");
    // A folder scan in another project can finish between the failed build and the switch.
    const synced = await syncInstalledExtensionsForProject({
      extensionApiMode: f.mode,
      extensionService: service,
      projectId: secondary,
      env: f.options.env,
    });
    expect(synced).toContainEqual({ installName: active.install_name, sourceHash: active.source_hash });
    expect(await published()).toMatchObject({
      id: active.id,
      status: "error",
      last_error_json: { code: "extension_webview_build_failed", webviewId: "example.view" },
    });
    expect((await switchBack()).id).not.toBe(active.id);
    expect((await readAcceptedRevision(bundled.targetPath, f.mode))?.id).toBe(accepted!.id);
    expect(await readFile(localNote, "utf8")).toBe("local only");
  },
  30_000,
);

testRegistry("refreshing a review reclaims superseded snapshots after concurrent reads", async (f) => {
  const { installed, recorded } = await f.first();
  const path = join(installed.targetPath, "extension.ts");
  const original = await readFile(path, "utf8");
  await writeFile(path, original.replace('title:"Version"', 'title:"My version"'));
  await f.publish("0.45.2");
  const { reviews } = f.upgradeService(recorded);
  let review = (await reviews.beginReview("test-project", "test-instance"))!;
  const directory = join(f.home, "extension-upgrade-reviews", review.id);
  for (let generation = 1; generation <= 3; generation++) {
    await writeFile(path, `${original}\n// local generation ${generation}`);
    const reads = Array.from({ length: 4 }, () =>
      reviews.readReviewFile("test-project", "test-instance", review.id, "extension.ts"),
    );
    review = (await reviews.refreshReview("test-project", "test-instance", review.id, review.revision))!;
    for (const file of await Promise.all(reads)) expect(file?.local).toContain("export default");
    expect(await reviews.readReviewFile("test-project", "test-instance", review.id, "extension.ts")).toMatchObject({
      local: `${original}\n// local generation ${generation}`,
    });
    expect((await readdir(directory)).filter((name) => name === "local" || name.startsWith("local-"))).toHaveLength(1);
  }
});
