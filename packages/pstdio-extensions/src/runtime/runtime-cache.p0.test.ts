import { afterEach, test } from "bun:test";
import { cleanup, runHostCacheReuse, runInterruptedCopy } from "./runtime-cache-scenario.fixture";

afterEach(cleanup);

// Separate host processes can take more than Bun's default five seconds on sandboxed Linux.
const hostTimeout = process.platform === "linux" ? 15_000 : undefined;

test(
  "a restarted host reuses unchanged runtime bundles and removes caches other hosts stopped using",
  runHostCacheReuse,
  hostTimeout,
);

test("an interrupted runtime package copy is never published", runInterruptedCopy);
