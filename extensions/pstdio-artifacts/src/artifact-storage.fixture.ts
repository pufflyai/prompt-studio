import { afterEach } from "bun:test";
import { createMemoryRecordDevices, createMemoryRecords } from "@pstdio/sdk/testing/bun";
import { artifactKinds } from "./artifact-catalog";

const fixtures = new Set<{ close(): Promise<void> }>();
export function artifactStorage() {
  const fixture = createMemoryRecords({ kinds: artifactKinds, ownerId: "pstdio.artifacts" });
  fixtures.add(fixture);
  return fixture.storage;
}
export function artifactDevices() {
  const fixture = createMemoryRecordDevices({ kinds: artifactKinds, ownerId: "pstdio.artifacts" });
  fixtures.add(fixture);
  return fixture;
}
afterEach(async () => {
  const expired = [...fixtures];
  fixtures.clear();
  await Promise.all(expired.map((f) => f.close()));
});
