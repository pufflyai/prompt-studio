import { expect, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import { createRuntimeCollections } from "@/lib/sync/collections";
import { getRuntimePaintCache } from "./runtime-paint-cache";

test("authority retirement makes cached project data unreachable and fences old writers", async () => {
  const previous = globalThis.indexedDB;
  globalThis.indexedDB = new IDBFactory();
  const owner = createRuntimeCollections({ baseUrl: "http://cache-runtime.invalid", token: "runtime-secret" });
  try {
    const cache = getRuntimePaintCache(owner);
    await cache.ready;
    const old = cache.writer("project", "metadata");
    old("accepted");
    await cache.flush();
    expect(cache.get("project", "metadata")).toBe("accepted");
    cache.retire();
    old("late old result");
    await cache.ready;
    await cache.flush();
    expect(cache.get("project", "metadata")).toBeUndefined();
    cache.writer("project", "metadata")("new authority");
    await cache.flush();
    expect(cache.get("project", "metadata")).toBe("new authority");
  } finally {
    await owner.dispose();
    globalThis.indexedDB = previous;
  }
});
