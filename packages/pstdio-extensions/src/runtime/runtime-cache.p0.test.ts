import { afterEach, test } from "bun:test";
import { runtimeQuarantineCase } from "./quarantine-runtime-case.fixture";
import { cleanup, runConcurrentLoads, runHostCacheReuse, runInterruptedCopy } from "./runtime-cache-scenario.fixture";

const quarantine = runtimeQuarantineCase(import.meta.resolve("./runtime-cache-scenario.fixture.ts"));
afterEach(async () => {
  try {
    await quarantine.drain();
  } finally {
    await cleanup();
  }
}, quarantine.cleanupTimeout);

// Separate host processes can take more than Bun's default five seconds on sandboxed Linux.
const hostTimeout = process.platform === "linux" ? 15_000 : undefined;

test(
  "a restarted host reuses unchanged runtime bundles and removes caches other hosts stopped using",
  runHostCacheReuse,
  hostTimeout,
);

test("an interrupted runtime package copy is never published", runInterruptedCopy);

test(
  "loading a newer version never removes a version that is still loading",
  () => quarantine.run("runConcurrentLoads", runConcurrentLoads),
  hostTimeout,
);
