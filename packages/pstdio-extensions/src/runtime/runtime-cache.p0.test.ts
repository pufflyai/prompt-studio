import { afterEach, test } from "bun:test";
import { runtimeQuarantineCase } from "./quarantine-runtime-case.fixture";
import {
  cleanup,
  runConcurrentLoads,
  runHostCacheReuse,
  runInterruptedCopy,
  runLiveHostUpgrade,
} from "./runtime-cache-scenario.fixture";

const quarantine = runtimeQuarantineCase(import.meta.resolve("./runtime-cache-scenario.fixture.ts"));
afterEach(async () => {
  try {
    await quarantine.drain();
  } finally {
    await cleanup();
  }
}, quarantine.cleanupTimeout);

test(
  "a restarted host reuses unchanged runtime bundles and removes caches other hosts stopped using",
  runHostCacheReuse,
);

test("an interrupted runtime package copy is never published", runInterruptedCopy);

test("loading a newer version never removes a version that is still loading", () =>
  quarantine.run("runConcurrentLoads", runConcurrentLoads));

test("a replacement worker can activate an upgrade after the running executable changes", runLiveHostUpgrade);
