import { expect, test } from "bun:test";
import { createScopedQueryClient } from "@pstdio/sdk/extensions";
import { IDBFactory } from "fake-indexeddb";
import { cachedQuery } from "./cached-query";
import { createPaintCache } from "./paint-cache";

test("cached content paints before the backend and refreshes without cancelling its one read", async () => {
  const cache = createPaintCache(new IDBFactory(), "session");
  await cache.ready;
  cache.put("project", "metadata", "cached");
  const queries = createScopedQueryClient({ runtimeId: "runtime", extensionId: "pstdio" });
  const held = Promise.withResolvers<string>();
  let reads = 0;
  const source = queries.query({
    id: "metadata",
    read: async () => {
      reads++;
      return held.promise;
    },
  });
  const display = cachedQuery(source, cache, "project", "metadata");
  const stop = display.subscribe(() => {});
  try {
    expect(display.getSnapshot()).toMatchObject({ data: "cached", fetching: true });
    expect(source.getSnapshot().data).toBeUndefined();
    held.resolve("fresh");
    await display.read();
    expect(reads).toBe(1);
    expect(display.getSnapshot().data).toBe("fresh");
    await cache.flush();
    expect(cache.get("project", "metadata")).toBe("fresh");
  } finally {
    stop();
    queries.dispose();
    cache.close();
  }
});

test("disk hydration and errors never replace a newer accepted live value", async () => {
  const cache = createPaintCache(new IDBFactory(), "session");
  const queries = createScopedQueryClient({ runtimeId: "runtime", extensionId: "pstdio" });
  const source = queries.query({ id: "metadata", read: () => "backend" });
  const display = cachedQuery(source, cache, "project", "metadata");
  source.accept("newest");
  cache.put("project", "metadata", "old disk");
  await cache.ready;
  expect(display.getSnapshot().data).toBe("newest");
  source.dispose();
  expect(display.getSnapshot().data).toBeUndefined();
  queries.dispose();
  cache.close();
});
