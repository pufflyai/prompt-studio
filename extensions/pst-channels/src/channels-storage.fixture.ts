import { afterEach } from "bun:test";
import { createMemoryRecords } from "@pstdio/sdk/testing/bun";
import { channelStorage } from "./channel-model";

const fixtures = new Set<{ close(): Promise<void> }>();
export function channelsStorage() {
  const fixture = createMemoryRecords(channelStorage);
  fixtures.add(fixture);
  return { ...fixture.storage, checkSubmission: fixture.checkSubmission };
}
afterEach(async () => {
  for (const fixture of fixtures) await fixture.close();
  fixtures.clear();
});
