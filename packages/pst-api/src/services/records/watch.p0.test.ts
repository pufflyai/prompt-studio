import { expect, test } from "bun:test";
import { LocalOrderer, openStore, Replica } from "pstdio-records";
import { createRecordWatcher } from "./watch";

test.each([
  { action: "refreshes once", stopEarly: false },
  { action: "stays closed", stopEarly: true },
])("a watched window $action after writes during a pending read", async ({ stopEarly }) => {
  const kind = "example/note";
  const schema = { [kind]: {} };
  const store = openStore({ path: ":memory:", schema });
  const replica = new Replica({ store, device: "device", schema });
  replica.orderer = new LocalOrderer();
  const captured = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const disposers = new Set<() => void>();
  let reads = 0;
  const watch = createRecordWatcher({
    ownerId: "example",
    ready: async () => ({ replica, disposers }),
    async query() {
      reads++;
      const { rows } = store.query({ kind, limit: 10 });
      captured.resolve();
      await release.promise;
      return {
        rows: rows.map(({ id, val, rev }) => ({ id, kind: "note", value: val, rev, at: "test" })),
        next: null,
        at: "test",
      };
    },
  });
  const windows: string[][] = [];
  const stop = watch({ kind: "note", limit: 10 }, ({ rows }) => windows.push(rows.map((row) => row.id)));
  try {
    await captured.promise;
    replica.save([{ id: "example:a", kind, set: { "/title": "first" } }]);
    replica.save([{ id: "example:b", kind, set: { "/title": "second" } }]);
    await store.durable();
    if (stopEarly) stop();
    release.resolve();
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(windows).toEqual(stopEarly ? [] : [[], ["example:a", "example:b"]]);
    expect(reads).toBe(stopEarly ? 1 : 2);
  } finally {
    release.resolve();
    stop();
    store.close();
  }
  expect(disposers.size).toBe(0);
});
