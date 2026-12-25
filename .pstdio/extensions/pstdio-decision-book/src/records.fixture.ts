import { afterEach } from "bun:test";
import { createMemoryRecords } from "@pstdio/sdk/testing/bun";
import { bookKinds } from "./records";

const fixtures = new Set<ReturnType<typeof createMemoryRecords>>();
export function bookStorage() {
  const fixture = createMemoryRecords({ kinds: bookKinds });
  fixtures.add(fixture);
  return fixture.storage;
}
afterEach(async () => {
  for (const fixture of fixtures) await fixture.close();
  fixtures.clear();
});
