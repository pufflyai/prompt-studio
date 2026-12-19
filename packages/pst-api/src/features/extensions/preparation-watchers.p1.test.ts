import { afterEach, expect, test } from "bun:test";
import { copyFile, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import { legacyExtensionApi } from "pstdio-api-contracts/extension-host";
import {
  configureExtensionPreparationWorker,
  stopExtensionPreparation,
  subscribePreparationEvents,
} from "pstdio-extensions";
import { createPreparationClient } from "pstdio-extensions/preparation-client";
import { runExtensionPreparation } from "./extension-preparation";
import { createRootWatcherClient } from "./extension-root-watcher-client";
import { createExtensionSourceWatcher } from "./extension-source-watcher";
import { createTestSkillExtensionSource } from "./test-utils/create-test-extension-source";

const cleanups: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

test.each([
  "initial attachment",
  "new root attachment",
  "reattachment",
])("a folder watcher discovers tools installed before %s", async (phase) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "preparation-root-gap-")));
  cleanups.push(() => rm(root, { recursive: true, force: true }));
  const extensions = join(root, "extensions");
  await mkdir(extensions);
  const client = createPreparationClient(
    () => new Worker(new URL("./extension-preparation-worker.ts", import.meta.url)),
  );
  cleanups.push(() => client.stop());
  const options = { home: join(root, "home") };
  const input = { id: "installed-tools", kind: "roots", rows: [{ path: extensions, ownerRoot: root }] };
  if (phase === "new root attachment") await client.run("watch.update", { ...input, rows: [] }, options);
  if (phase === "reattachment") {
    await client.run("watch.update", input, options);
    await client.run("watch.dispose", { id: input.id }, options);
  }
  // Installation can finish while a watcher is absent or its registration is queued.
  await mkdir(join(extensions, "tool"));
  await writeFile(join(extensions, "tool", "package.json"), JSON.stringify({ name: "tool" }));
  const notifications: string[] = [];
  client.subscribe((event) => {
    if (event.watchId === input.id && typeof event.sourcePath === "string") notifications.push(event.sourcePath);
  });
  await client.run("watch.update", input, options);
  expect(notifications).toContain(extensions);
  const delivered = notifications.length;
  await client.run("watch.update", input, options);
  expect(notifications).toHaveLength(delivered);
  await client.run("watch.dispose", { id: input.id }, options);
});

test.each([
  "initial attachment",
  "new source attachment",
  "reattachment",
])("a delayed source watcher reconciles editable files after %s", async (phase) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "preparation-watch-gap-")));
  cleanups.push(() => rm(root, { recursive: true, force: true }));
  const sourcePath = join(root, "extension");
  await mkdir(sourcePath);
  const skill = join(sourcePath, "SKILL.md");
  const copy = join(root, "workspace-skill.md");
  await writeFile(skill, "Old steps");
  await copyFile(skill, copy);
  const client = createPreparationClient(
    () => new Worker(new URL("./extension-preparation-worker.ts", import.meta.url)),
  );
  cleanups.push(() => client.stop());
  const options = { home: join(root, "home") };
  const input = {
    id: "editable-source",
    kind: "sources",
    rows: [{ install_name: "fixture", source_path: sourcePath }],
    sourcePaths: [],
    reconcileAll: true,
  };
  if (phase === "new source attachment") await client.run("watch.update", { ...input, rows: [] }, options);
  if (phase === "reattachment") {
    await client.run("watch.update", input, options);
    await client.run("watch.dispose", { id: input.id }, options);
  }
  const notifications: string[] = [];
  client.subscribe((event) => {
    if (event.watchId === input.id && typeof event.sourcePath === "string") notifications.push(event.sourcePath);
  });
  // The foreground operation completed while registration was still queued.
  await writeFile(skill, "New steps");
  await client.run("watch.update", input, options);
  expect(notifications).toContain(sourcePath);
  for (const path of notifications) await copyFile(join(path, "SKILL.md"), copy);
  expect(await readFile(copy, "utf8")).toBe("New steps");
  const delivered = notifications.length;
  await client.run("watch.update", input, options);
  expect(notifications).toHaveLength(delivered);
  await client.run("watch.dispose", { id: input.id }, options);
});

test("a focused update attaches every newly listed source before reconciling it", async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "preparation-watch-batch-")));
  cleanups.push(() => rm(root, { recursive: true, force: true }));
  const paths = [join(root, "first"), join(root, "second")];
  for (const path of paths) {
    await mkdir(path);
    await writeFile(join(path, "SKILL.md"), "Old steps");
  }
  const client = createPreparationClient(
    () => new Worker(new URL("./extension-preparation-worker.ts", import.meta.url)),
  );
  cleanups.push(() => client.stop());
  const options = { home: join(root, "home") };
  const input = {
    id: "batch",
    kind: "sources",
    rows: paths.map((path) => ({ install_name: path, source_path: path })),
    sourcePaths: [],
    reconcileAll: false,
  };
  await client.run("watch.update", { ...input, rows: [] }, options);
  await client.run("watch.update", { ...input, sourcePaths: [paths[0]] }, options);
  const changed = Promise.withResolvers<void>();
  const unsubscribe = client.subscribe((event) => {
    if (event.watchId === input.id && event.sourcePath === paths[1]) changed.resolve();
  });
  try {
    await writeFile(join(paths[1]!, "SKILL.md"), "New steps");
    // A later focused refresh must not establish its watch after this edit.
    await client.run("watch.update", { ...input, sourcePaths: [paths[1]] }, options);
    await changed.promise;
    expect(await readFile(join(paths[1]!, "SKILL.md"), "utf8")).toBe("New steps");
  } finally {
    unsubscribe();
    await client.run("watch.dispose", { id: input.id }, options);
  }
});

test("an attachment failure leaves a repaired source eligible for reconciliation", async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "preparation-watch-repair-")));
  cleanups.push(() => rm(root, { recursive: true, force: true }));
  const sourcePath = join(root, "extension");
  const client = createPreparationClient(
    () => new Worker(new URL("./extension-preparation-worker.ts", import.meta.url)),
  );
  cleanups.push(() => client.stop());
  const options = { home: join(root, "home") };
  const input = {
    id: "repair",
    kind: "sources",
    sourcePaths: [sourcePath],
    reconcileAll: false,
    rows: [{ install_name: "fixture", source_path: sourcePath }],
  };
  await client.run("watch.update", { ...input, rows: [] }, options);
  const failure = await client.run("watch.update", input, options).catch((error) => error);
  expect(failure).toBeInstanceOf(Error);
  await mkdir(sourcePath);
  await writeFile(join(sourcePath, "SKILL.md"), "New steps");
  const notifications: string[] = [];
  client.subscribe((event) => {
    if (event.watchId === input.id && typeof event.sourcePath === "string") notifications.push(event.sourcePath);
  });
  await client.run("watch.update", input, options);
  expect(notifications).toContain(sourcePath);
  await client.run("watch.dispose", { id: input.id }, options);
});

test("reattachment identifies offline source changes before slow frontend reconciliation", async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "preparation-watch-offline-")));
  cleanups.push(() => rm(root, { recursive: true, force: true }));
  const sourcePath = createTestSkillExtensionSource({
    root,
    name: "source",
    installName: "source",
    displayName: "Source",
  });
  const skill = join(sourcePath, "SKILL.md");
  await writeFile(skill, "accepted");
  const client = createPreparationClient(
    () => new Worker(new URL("./extension-preparation-worker.ts", import.meta.url)),
  );
  cleanups.push(() => client.stop());
  const input = {
    id: "offline",
    kind: "sources",
    rows: [{ install_name: "source", source_path: sourcePath, source_hash: "opaque-source-version" }],
    sourcePaths: [],
    reconcileAll: true,
  };
  const options = { home: join(root, "home") };
  const revision = await client.run("runtime.prepare", { sourcePath, extensionApiMode: legacyExtensionApi }, options);
  await client.run("runtime.accept", { sourcePath, revision }, options);
  const events: Record<string, unknown>[] = [];
  client.subscribe((event) => {
    if (event.attachment) events.push(event);
  });
  await client.run("watch.update", input, options);
  expect(events.at(-1)?.changed).toBe(false);
  await client.run("watch.dispose", { id: input.id }, options);
  await writeFile(skill, "offline edit");
  await client.run("watch.update", input, options);
  expect(events.at(-1)?.changed).toBe(true);
  await client.run("watch.dispose", { id: input.id }, options);
});

test.each([
  "root",
  "source",
] as const)("a %s watch recovers when a later worker starts after a failed replacement", async (kind) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "preparation-watch-retry-")));
  cleanups.push(() => rm(root, { recursive: true, force: true }));
  const source = createTestSkillExtensionSource({ root, name: "source", installName: "source", displayName: "Source" });
  const watchPath = kind === "root" ? join(root, "extensions") : source;
  const makeWorker = () => new Worker(new URL("./extension-preparation-worker.ts", import.meta.url));
  configureExtensionPreparationWorker(makeWorker);
  cleanups.push(async () => {
    await stopExtensionPreparation();
    configureExtensionPreparationWorker(makeWorker);
  });

  const failure = Promise.withResolvers<unknown>();
  const onError = (error: unknown) => failure.resolve(error);
  const watcher =
    kind === "root"
      ? await createRootWatcherClient({
          listExtensionRoots: async () => [{ path: watchPath, ownerRoot: root, sync: async () => {} }],
          onError,
        })
      : await createExtensionSourceWatcher({
          listInstalledSources: async () => [{ install_name: "source", source_path: source }],
          onSourceChanged: async () => {},
          onError,
        });
  cleanups.push(async () => watcher.dispose());

  const reattached = Promise.withResolvers<void>();
  const edited = Promise.withResolvers<void>();
  let editing = false;
  let attempts = 0;
  let started = 0;
  const unsubscribe = subscribePreparationEvents((event) => {
    if (started === 0 || event.sourcePath !== watchPath) return;
    if (event.attachment) reattached.resolve();
    else if (editing) edited.resolve();
  });
  cleanups.push(async () => unsubscribe());
  configureExtensionPreparationWorker(() => {
    attempts++;
    if (attempts === 1) throw new Error("Temporary preparation worker startup failure");
    const worker = makeWorker();
    started++;
    return worker;
  });
  expect(await failure.promise).toMatchObject({ message: "Temporary preparation worker startup failure" });

  // An unrelated successful job starts the slot after the restoration request failed.
  expect(await runExtensionPreparation("source.hash", { sourcePath: source })).toEqual(expect.any(String));
  const wasReattached = await Promise.race([reattached.promise.then(() => true), Bun.sleep(5_000).then(() => false)]);
  expect(wasReattached).toBe(true);
  // As in extension-watch-process.p1, the native macOS stream starts after Bun acknowledges attachment.
  if (process.platform === "darwin") await Bun.sleep(150);
  editing = true;
  await writeFile(join(watchPath, kind === "root" ? "new-tool.txt" : "SKILL.md"), "New contents");
  const sawEdit = await Promise.race([edited.promise.then(() => true), Bun.sleep(5_000).then(() => false)]);
  expect(sawEdit).toBe(true);
  expect(attempts).toBe(2);
  expect(started).toBe(1);
}, 20_000);
