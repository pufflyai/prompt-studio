import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { coreNativeFixture } from "../native/engine.fixture";
import { NativeOverlay, nativeInventory } from "../native/metadata";
import { nativeMetadataTypes } from "../native/metadata-types";
import { captureNativeStoreReferences } from "../native/reachability";
import { readNativeStoreReferences } from "./native-inventory";

test("read-only Native inventory includes a live writer and remains available after its Store closes", async () => {
  const f = await coreNativeFixture();
  try {
    const expected = captureNativeStoreReferences(f.store);
    expect(expected.references.size).toBeGreaterThan(0);
    const before = await readFile(f.store.path);
    expect(readNativeStoreReferences(f.store.path)).toEqual(expected);
    expect(await readFile(f.store.path)).toEqual(before);

    await f.engine.close();
    await f.files.close();
    f.store.close();
    const closedBytes = await readFile(f.store.path);
    expect(readNativeStoreReferences(f.store.path)).toEqual(expected);
    expect(await readFile(f.store.path)).toEqual(closedBytes);
  } finally {
    await f.close();
  }
});

test("read-only Native inventory retains references from every stored issuer authority", async () => {
  const first = await coreNativeFixture();
  let second: Awaited<ReturnType<typeof coreNativeFixture>> | undefined;
  const failures: unknown[] = [];
  try {
    second = await coreNativeFixture(undefined, { device: "previous-device" });
    const retained = second;
    first.store.plan("commit", (read) => {
      const overlay = new NativeOverlay(read);
      for (const type of nativeMetadataTypes) for (const row of nativeInventory(retained.store, type)) overlay.put(row);
      return { batch: overlay.patch(), value: undefined };
    });
    await first.store.durable();
    const result = readNativeStoreReferences(first.store.path);
    expect(result.issuers.has(first.signer.ref.secretRef)).toBe(true);
    expect(result.issuers.has(second.signer.ref.secretRef)).toBe(true);
    expect(result).toEqual(captureNativeStoreReferences(first.store));
  } catch (error) {
    failures.push(error);
  }
  const results = await Promise.allSettled([first.close(), second?.close()]);
  for (const result of results) if (result.status === "rejected") failures.push(result.reason);
  if (failures.length === 1) throw failures[0];
  if (failures.length) throw new AggregateError(failures, "Native inventory and fixture cleanup failed");
});

test("read-only Native inventory rejects missing and incompatible files without creating or migrating them", async () => {
  const root = await mkdtemp(join(tmpdir(), "records-native-inventory-"));
  try {
    const missing = join(root, "missing.db");
    expect(() => readNativeStoreReferences(missing)).toThrow();
    expect(existsSync(missing)).toBe(false);
    const path = join(root, "unrelated.db");
    const database = new Database(path, { create: true });
    try {
      database.exec("CREATE TABLE original (id TEXT PRIMARY KEY)");
    } finally {
      database.close();
    }
    const before = await readFile(path);
    expect(() => readNativeStoreReferences(path)).toThrow();
    expect(await readFile(path)).toEqual(before);
    const reader = new Database(path, { readonly: true });
    try {
      expect(reader.query("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all()).toEqual([
        { name: "original" },
      ]);
    } finally {
      reader.close();
    }
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});
