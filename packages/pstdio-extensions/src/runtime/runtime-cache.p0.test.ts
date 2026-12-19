import { afterEach, test } from "bun:test";
import { cleanup, runHostCacheReuse, runInterruptedCopy } from "./runtime-cache-scenario.fixture";

afterEach(cleanup);

// Three cold host processes can exceed Bun's five seconds on sandboxed Linux and busy macOS hosts.
const hostTimeout = process.platform === "linux" || process.platform === "darwin" ? 15_000 : undefined;

test(
  "a restarted host reuses unchanged runtime bundles and removes caches other hosts stopped using",
  runHostCacheReuse,
  hostTimeout,
);

test("an interrupted runtime package copy is never published", runInterruptedCopy);
