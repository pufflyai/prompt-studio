import { afterEach } from "bun:test";
import { createMemoryRecords } from "@pstdio/sdk/testing/bun";
import { sessionKinds } from "./session-kinds";

const fixtures = new Set<ReturnType<typeof createMemoryRecords>>();
export const sessionStorage = () => {
  const fixture = createMemoryRecords({ kinds: sessionKinds });
  fixtures.add(fixture);
  return fixture.storage;
};
afterEach(async () => {
  for (const fixture of fixtures) await fixture.close();
  fixtures.clear();
});
