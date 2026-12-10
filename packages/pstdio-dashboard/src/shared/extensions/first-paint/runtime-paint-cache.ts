import {
  browserPaintCacheIdentity,
  browserSessionStorageKey,
  rotateBrowserPaintCacheIdentity,
} from "@/lib/browser-session";
import { createRuntimeState } from "@/lib/sync/runtime-state";
import { createPaintCache } from "./paint-cache";

// Presentation identity survives runtime credential rotation, but never authority retirement.
export const getRuntimePaintCache = createRuntimeState((owner) => {
  const storageKey = `${browserSessionStorageKey(owner.connection.baseUrl)}.paint-cache`;
  let generation = 0;
  let current = createPaintCache(globalThis.indexedDB, browserPaintCacheIdentity(owner.connection.baseUrl));
  const replace = (identity: string) => {
    generation++;
    current.close();
    current = createPaintCache(globalThis.indexedDB, identity);
  };
  const changed = (event: StorageEvent) => {
    if (event.key === storageKey && event.newValue) replace(event.newValue);
  };
  globalThis.window?.addEventListener("storage", changed);
  owner.onDispose(() => {
    current.close();
    globalThis.window?.removeEventListener("storage", changed);
  });
  const writer = (project: string, key: string) => {
    const issued = generation;
    const target = current;
    return (value: unknown) => {
      void target.ready.then(() => {
        if (!owner.isDisposed() && generation === issued) target.put(project, key, value);
      });
    };
  };
  return {
    get ready() {
      return current.ready;
    },
    get: (project: string, key: string) => current.get(project, key),
    put: (project: string, key: string, value: unknown) => writer(project, key)(value),
    writer,
    retire() {
      // Rotating the namespace makes old disk bytes unreachable, including a peer's delayed writes.
      // Normal cache pruning still bounds and expires unreachable namespaces.
      const identity = rotateBrowserPaintCacheIdentity(owner.connection.baseUrl);
      replace(identity);
    },
    clearProject(project: string) {
      generation++;
      current.clearProject(project);
    },
    flush: () => current.flush(),
    close: () => current.close(),
  };
});
