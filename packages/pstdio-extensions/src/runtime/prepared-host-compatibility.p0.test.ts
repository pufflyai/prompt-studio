import { afterEach, test } from "bun:test";
import { cleanup, runCompatibility, runLiveUpgrade } from "./prepared-host-compatibility-scenario.fixture";
import { runtimeQuarantineCase } from "./quarantine-runtime-case.fixture";

const quarantine = runtimeQuarantineCase(import.meta.resolve("./prepared-host-compatibility-scenario.fixture.ts"));
afterEach(async () => {
  try {
    await quarantine.drain();
  } finally {
    await cleanup();
  }
}, quarantine.cleanupTimeout);

test(
  "a restarted host reuses prepared bundles but a replaced executable rejects their acceptance",
  () => quarantine.run("runCompatibility", runCompatibility),
  process.platform === "linux" ? 15_000 : undefined,
);

test("a replacement worker accepts a live upgrade but the next host rebuilds it", runLiveUpgrade, 15_000);
