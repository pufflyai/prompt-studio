import { afterEach } from "bun:test";
import { createMemoryRecords } from "@pstdio/sdk/testing/bun";
import extension from "../extension";

const fixtures = new Set<ReturnType<typeof createMemoryRecords>>();
export const terminalStorage = () => {
  const fixture = createMemoryRecords({ kinds: extension.storage!.kinds, projectId: "project" });
  fixtures.add(fixture);
  return fixture.storage;
};
afterEach(async () => {
  for (const fixture of fixtures) await fixture.close();
  fixtures.clear();
});
