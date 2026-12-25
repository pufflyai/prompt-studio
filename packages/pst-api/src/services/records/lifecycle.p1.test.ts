import { expect, test } from "bun:test";
import { openStore, Replica } from "pstdio-records";
import type { OpenRecordsSpace } from "./file-reference-guard";
import { closeRecordSpaces } from "./lifecycle";
import { LocalObservations } from "./local-observations";
import type { SpaceHandle } from "./service";

const handle = (key: string) => {
  const schema = { "pstdio.test/item": {} };
  const store = openStore({ path: ":memory:", schema });
  return {
    key,
    store,
    replica: new Replica({ store, device: "test-device", schema }),
    disposers: new Set<() => void | Promise<void>>(),
    local: new LocalObservations(),
    validateReferences() {},
  } satisfies SpaceHandle;
};

test("space shutdown drains consumers before closing any same-project source store", async () => {
  const source = handle("p\0private");
  const consumer = handle("p\0project");
  const release = Promise.withResolvers<void>();
  const sourceDisposed = Promise.withResolvers<void>();
  source.store.commit({
    puts: [
      {
        id: "source",
        kind: "pstdio.test/item",
        val: { value: "retained" },
        canon: null,
        rev: 0,
        stamps: {},
        deleted: false,
        vdeleted: false,
      },
    ],
  });
  await source.store.durable();
  let observed: unknown;
  source.disposers.add(() => {
    sourceDisposed.resolve();
  });
  consumer.disposers.add(async () => {
    await release.promise;
    observed = source.store.get("source")?.val.value;
  });
  const spaces = new Map<string, OpenRecordsSpace>([
    [source.key, { projectId: "p", promise: Promise.resolve(source), handle: source }],
    [consumer.key, { projectId: "p", promise: Promise.resolve(consumer), handle: consumer }],
  ]);
  const closing = closeRecordSpaces(spaces, "p");
  void closing.catch(() => {});
  try {
    await sourceDisposed.promise;
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(() => source.store.get("source")).not.toThrow();
    release.resolve();
    await closing;
    expect(observed).toBe("retained");
    expect(() => source.store.get("source")).toThrow();
    expect(() => consumer.store.get("source")).toThrow();
    expect(spaces.size).toBe(0);
  } finally {
    release.resolve();
    await closing.catch(() => {});
    source.store.close();
    consumer.store.close();
  }
});

test("a disposer failure still drains other consumers before closing their source", async () => {
  const source = handle("p\0private");
  const consumer = handle("p\0project");
  source.store.commit({
    puts: [
      {
        id: "source",
        kind: "pstdio.test/item",
        val: { value: "retained" },
        canon: null,
        rev: 0,
        stamps: {},
        deleted: false,
        vdeleted: false,
      },
    ],
  });
  await source.store.durable();
  let observed: unknown;
  source.disposers.add(() => {
    throw new Error("Source disposer failed");
  });
  consumer.disposers.add(async () => {
    await new Promise<void>((resolve) => setImmediate(resolve));
    observed = source.store.get("source")?.val.value;
  });
  const spaces = new Map<string, OpenRecordsSpace>([
    [source.key, { projectId: "p", promise: Promise.resolve(source), handle: source }],
    [consumer.key, { projectId: "p", promise: Promise.resolve(consumer), handle: consumer }],
  ]);
  try {
    await expect(closeRecordSpaces(spaces, "p")).rejects.toThrow("Records cleanup failed");
    expect(observed).toBe("retained");
    expect(() => source.store.get("source")).toThrow();
    expect(() => consumer.store.get("source")).toThrow();
  } finally {
    source.store.close();
    consumer.store.close();
  }
});
