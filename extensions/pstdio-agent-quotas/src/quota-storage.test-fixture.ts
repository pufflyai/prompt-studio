import { afterEach } from "bun:test";
import { createMemoryRecords } from "@pstdio/sdk/testing/bun";
import { quotaKinds } from "./quota-storage";

const fixtures = new Set<ReturnType<typeof createMemoryRecords>>();
export const quotaStorage = () => {
  const fixture = createMemoryRecords({ kinds: quotaKinds });
  fixtures.add(fixture);
  return fixture.storage;
};
afterEach(async () => {
  for (const fixture of fixtures) await fixture.close();
  fixtures.clear();
});
