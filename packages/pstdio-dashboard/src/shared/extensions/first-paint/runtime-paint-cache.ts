import { browserPaintCacheIdentity } from "@/lib/browser-session";
import { createRuntimeState } from "@/lib/sync/runtime-state";
import { createPaintCache, type PaintCache } from "./paint-cache";

// Presentation identity survives runtime credential rotation. Tokens never reach IndexedDB.
export const getRuntimePaintCache = createRuntimeState((owner) => {
  let current: PaintCache | undefined;
  const ready = (async () => {
    const authority = browserPaintCacheIdentity(owner.connection.baseUrl);
    if (owner.isDisposed()) return;
    current = createPaintCache(globalThis.indexedDB, authority);
    await current.ready;
  })().catch(() => undefined);
  owner.onDispose(() => current?.close());
  return {
    ready,
    get: (project: string, key: string) => current?.get(project, key),
    put: (project: string, key: string, value: unknown) => {
      void ready.then(() => {
        if (!owner.isDisposed()) current?.put(project, key, value);
      });
    },
    clearProject: (project: string) => {
      void ready.then(() => {
        if (!owner.isDisposed()) current?.clearProject(project);
      });
    },
    flush: async () => {
      await ready;
      await current?.flush();
    },
    close: () => current?.close(),
  };
});
