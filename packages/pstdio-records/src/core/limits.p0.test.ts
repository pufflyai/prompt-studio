import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LocalOrderer, Replica } from "../engine/replica";
import { openStore, type Store } from "../store/store";
import { recordBytes, storageLimits } from "./limits";
import type { Change } from "./types";

const stores: Store[] = [];
const roots: string[] = [];
const open = () => {
  const dir = mkdtempSync(join(tmpdir(), "records-limits-"));
  roots.push(dir);
  const store = openStore({ dir, schema: { "test/item": {} } });
  stores.push(store);
  const replica = new Replica({ store, device: "A", schema: store.schema });
  replica.orderer = new LocalOrderer();
  return replica;
};
afterEach(() => {
  for (const store of stores.splice(0)) store.close();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
const sized = (size: number) => ({ value: "x".repeat(size - recordBytes({ value: "" })) });
const change = (id: string, size: number) =>
  ({ id, kind: "test/item", set: { "/value": sized(size).value } }) satisfies Change;

test("256 KiB records fit; one additional byte refuses the entire save", () => {
  const r = open();
  r.save([change("fits", storageLimits.recordBytes)]);
  expect(recordBytes(r.store.get("fits")!.val)).toBe(storageLimits.recordBytes);
  expect(() => r.save([change("small", 20), change("large", storageLimits.recordBytes + 1)])).toThrow("Storage record");
  expect(r.store.get("small")).toBeUndefined();
  expect(r.store.get("large")).toBeUndefined();
  expect(r.meta().saveN).toBe(1);
});

test("4 MiB groups fit; a larger group leaves no record or pending save", () => {
  const r = open();
  const count = storageLimits.commitBytes / storageLimits.recordBytes;
  r.save(Array.from({ length: count }, (_, index) => change(`fit${index}`, storageLimits.recordBytes)));
  expect(r.store.count()).toBe(count);
  expect(() =>
    r.save(Array.from({ length: count + 1 }, (_, index) => change(`over${index}`, storageLimits.recordBytes))),
  ).toThrow("Storage commit");
  expect(r.store.get("over0")).toBeUndefined();
  expect(r.pendingCount()).toBe(0);
});

test("multibyte text is measured as UTF-8 bytes and caller mutation cannot change a save", () => {
  const r = open();
  const input = change("r", 20);
  r.orderer = null;
  const save = r.save([input]);
  input.set!["/value"] = "changed";
  expect(save.changes[0].set?.["/value"]).not.toBe("changed");
  expect(recordBytes({ value: "😀" })).toBe(16);
});
