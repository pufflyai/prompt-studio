import { expect, spyOn, test } from "bun:test";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { legacyExtensionApi } from "pstdio-api-contracts/extension-host";
import * as extensions from "pstdio-extensions";
import { readAcceptedRevision, stopExtensionPreparation } from "pstdio-extensions";
import type { PreparationEvent } from "pstdio-extensions/preparation-client";
import { loadExtensionSource } from "./extension-runtime";
import { createExtensionSourceWatcher } from "./extension-source-watcher";
import type { ExtensionWatchProcess } from "./extension-watch-process";
import { createTestSkillExtensionSource } from "./test-utils/create-test-extension-source";

test("a watch event for the hash the runtime just adopted reconciles without rebuilding the source", async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "source-watcher-adoption-")));
  const previousHome = process.env.PSTDIO_HOME;
  process.env.PSTDIO_HOME = join(root, "home");
  const source = createTestSkillExtensionSource({ root, name: "source", installName: "source", displayName: "Source" });
  await loadExtensionSource(source, { accepted: true });
  const revision = (await readAcceptedRevision(source, legacyExtensionApi))!;
  const adopted = revision.sourceHash;
  const listeners = new Set<(event: PreparationEvent) => void>();
  let watchId = "";
  const watchProcess = {
    run: async ({ input }: { input: { id: string } }) => {
      watchId = input.id;
    },
    subscribe: (listener: (event: PreparationEvent) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    stop: async () => {},
  } as unknown as ExtensionWatchProcess;
  const rebuilt: string[] = [];
  const reconciled: string[] = [];
  const emit = (sourceHash: string) => {
    const changed = Promise.withResolvers<void>();
    done = changed;
    for (const listener of listeners) listener({ watchId, sourcePath: source, sourceHash });
    return changed.promise;
  };
  let done: ReturnType<typeof Promise.withResolvers<void>> | undefined;
  const watcher = await createExtensionSourceWatcher(
    {
      listInstalledSources: async () => [{ install_name: "source", source_path: source, source_hash: "previous" }],
      onSourceChanged: async (path) => {
        rebuilt.push(path);
      },
      onSourceAttached: async (path) => {
        reconciled.push(path);
      },
      afterSourceChanged: async () => done?.resolve(),
    },
    watchProcess,
  );
  try {
    // An upgrade writes into the watched folder the bytes the runtime already adopted.
    await watcher.adopt(source);
    await emit(adopted);
    expect(rebuilt).toEqual([]);
    expect(reconciled).toEqual([source]);

    await emit("edited");
    expect(rebuilt).toEqual([source]);

    // Reattaching another project to the same runtime revision must not
    // erase the fact that the frontend has moved on since acceptance.
    await watcher.adopt(source);
    await emit(adopted);
    expect(rebuilt).toEqual([source, source]);

    // A delayed older adoption must not turn a real revert into a repeated event.
    const delayed = Promise.withResolvers<typeof revision>();
    const read = spyOn(extensions, "readAcceptedRevision")
      .mockImplementationOnce(() => delayed.promise)
      .mockResolvedValueOnce({ ...revision, sourceHash: "newer" });
    try {
      const earlier = watcher.adopt(source);
      await watcher.adopt(source);
      delayed.resolve({ ...revision, sourceHash: "older" });
      await earlier;
    } finally {
      read.mockRestore();
    }
    await emit("newer");
    expect(rebuilt).toHaveLength(2);
    await emit("older");
    expect(rebuilt).toHaveLength(3);
  } finally {
    await watcher.dispose();
    await stopExtensionPreparation();
    if (previousHome === undefined) delete process.env.PSTDIO_HOME;
    else process.env.PSTDIO_HOME = previousHome;
    await rm(root, { recursive: true, force: true });
  }
});
