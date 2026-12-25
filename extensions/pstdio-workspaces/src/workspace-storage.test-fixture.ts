import { afterEach } from "bun:test";
import { savedViewsKind } from "@pstdio/sdk/extensions";
import { createMemoryRecords } from "@pstdio/sdk/testing/bun";

const fixtures = new Set<ReturnType<typeof createMemoryRecords>>();
export const workspaceStorage = () => {
  const fixture = createMemoryRecords({ kinds: { view: savedViewsKind } });
  fixtures.add(fixture);
  return fixture.storage;
};
afterEach(async () => {
  for (const fixture of fixtures) await fixture.close();
  fixtures.clear();
});
