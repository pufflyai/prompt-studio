import { expect, test } from "bun:test";
import { createInvocationScope } from "pstdio-extensions";
import { resourceReadSignal } from "./resource-read-signal";

test("scope close gates presentation reads before awaiting later resource cleanup", async () => {
  const scope = createInvocationScope({ logger: { info() {}, warn() {}, error() {} } });
  const reads = resourceReadSignal(scope)!;
  const release = Promise.withResolvers<void>();
  scope.register(() => release.promise);
  const closing = scope.close();
  try {
    expect(reads.aborted).toBe(true);
    expect(scope.signal.aborted).toBe(false);
  } finally {
    release.resolve();
    await closing;
  }
});
