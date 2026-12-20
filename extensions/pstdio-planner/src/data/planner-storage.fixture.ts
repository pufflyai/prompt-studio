import { afterEach } from "bun:test";
import { createMemoryRecords } from "@pstdio/sdk/testing/bun";
import { plannerKinds } from "./planner-kinds";

const fixtures = new Set<ReturnType<typeof createMemoryRecords>>();
export const plannerStorage = (options: Omit<Parameters<typeof createMemoryRecords>[0], "kinds"> = {}) => {
  const fixture = createMemoryRecords({ ...options, kinds: plannerKinds });
  fixtures.add(fixture);
  return fixture.storage;
};
afterEach(async () => {
  for (const fixture of fixtures) await fixture.close();
  fixtures.clear();
});
