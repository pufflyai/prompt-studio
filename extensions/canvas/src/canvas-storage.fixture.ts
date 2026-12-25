import { afterEach } from "bun:test";
import { createMemoryRecordDevices, createMemoryRecords } from "@pstdio/sdk/testing/bun";
import { canvasKinds } from "./canvas-storage";

const fixtures = new Set<{ close(): Promise<void> }>();
export function canvasDevices() {
  const pair = createMemoryRecordDevices({ kinds: canvasKinds });
  fixtures.add(pair);
  return pair;
}
export function canvasStorage() {
  const fixture = createMemoryRecords({ kinds: canvasKinds });
  fixtures.add(fixture);
  return fixture.storage;
}
afterEach(async () => {
  for (const fixture of fixtures) await fixture.close();
  fixtures.clear();
});
