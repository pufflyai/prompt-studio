import { afterEach } from "bun:test";
import type { ExtensionStorageApi, JsonObject } from "@pstdio/sdk/extensions";
import { createMemoryRecords } from "@pstdio/sdk/testing/bun";
import { cloudSlot, cloudStorage, type workQueue, writeCloud } from "../cloud-records";

const fixtures = new Set<ReturnType<typeof createMemoryRecords>>();
export function createRunStorage() {
  const fixture = createMemoryRecords(cloudStorage);
  fixtures.add(fixture);
  return fixture.storage;
}
afterEach(async () => {
  const expired = [...fixtures];
  fixtures.clear();
  await Promise.all(expired.map((f) => f.close()));
});

export async function seedRun(store: ExtensionStorageApi, key: string, run: object) {
  const slot = await cloudSlot(store, "runs", key);
  if (!(await writeCloud(slot, run as JsonObject))) throw new Error("Run fixture conflict.");
}
export async function seedWork(
  store: ExtensionStorageApi,
  kind: Parameters<typeof workQueue>[1],
  key: string,
  item: object,
) {
  const slot = await cloudSlot(store, kind, key);
  if (!(await writeCloud(slot, { value: item as JsonObject }))) throw new Error("Work fixture conflict.");
}
