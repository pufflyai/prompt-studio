import { afterEach } from "bun:test";
import { createMemoryRecords } from "@pstdio/sdk/testing/bun";
import { catalogKinds } from "./catalog";

const fixtures = new Set<{ close(): Promise<void> }>();
export function githubStorage() {
  const fixture = createMemoryRecords({ kinds: catalogKinds });
  fixtures.add(fixture);
  return fixture.storage;
}
afterEach(async () => {
  const expired = [...fixtures];
  fixtures.clear();
  await Promise.all(expired.map((f) => f.close()));
});
