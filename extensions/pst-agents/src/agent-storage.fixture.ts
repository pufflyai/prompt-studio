import { afterEach } from "bun:test";
import { createMemoryRecords } from "@pstdio/sdk/testing/bun";
import { supervisorStorage } from "./indexes";

const fixtures = new Set<ReturnType<typeof createMemoryRecords>>();
export function agentStorage() {
  const fixture = createMemoryRecords({ ...supervisorStorage, projectId: "test-project" });
  fixtures.add(fixture);
  return { ...fixture.storage, checkSubmission: fixture.checkSubmission };
}
afterEach(async () => {
  const expired = [...fixtures];
  fixtures.clear();
  await Promise.all(expired.map((f) => f.close()));
});
