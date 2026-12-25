import { afterEach } from "bun:test";
import { createMemoryRecordDevices, createMemoryRecords } from "@pstdio/sdk/testing/bun";

const fixtures = new Set<{ close(): Promise<void> }>();
export function noteStorage() {
  const fixture = createMemoryRecords({ kinds: {}, ownerId: "pstdio.notes" });
  fixtures.add(fixture);
  return fixture.storage;
}
export function noteDevices() {
  const fixture = createMemoryRecordDevices({ kinds: {}, ownerId: "pstdio.notes" });
  fixtures.add(fixture);
  return fixture;
}
afterEach(async () => {
  const expired = [...fixtures];
  fixtures.clear();
  await Promise.all(expired.map((f) => f.close()));
});
