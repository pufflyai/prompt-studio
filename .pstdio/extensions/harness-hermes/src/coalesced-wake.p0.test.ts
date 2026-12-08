import { expect, test } from "bun:test";
import { createMemoryStorage } from "@pstdio/sdk/testing";
import { coalesceWake, markRunningWakePending } from "./coalesced-wake";

test("events during a slow turn run one fresh check under the same lease", async () => {
  const storage = createMemoryStorage();
  const context = (invocationId: string) => ({ invocationId, storage, signal: new AbortController().signal });
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let checks = 0;
  const first = coalesceWake(context("first"), async () => {
    checks++;
    if (checks === 1) {
      started.resolve();
      await release.promise;
      throw new Error("First model turn failed");
    }
    return checks;
  });
  await started.promise;
  const pending = await Promise.all([
    markRunningWakePending(context("change")),
    coalesceWake(context("other"), async () => {
      throw new Error("Overlapping turn");
    }),
  ]);
  expect(pending).toEqual([true, { state: "queued" }]);
  release.resolve();
  expect(await first).toBe(2);
  expect(await markRunningWakePending(context("new"))).toBe(false);
});
