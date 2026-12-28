import { test } from "bun:test";
import { apiRequest, sqliteEnv, verifySqliteApplication } from "../helpers/sqlite-application";
import { runtimeAuthorization, startPackagedServe, stopProcess } from "./packaged-serve-helpers";
import { setupPackagedSmokeTests } from "./packaged-smoke-setup";
import { PACKAGED_TEST_TIMEOUT } from "./packaged-test-timeout";

setupPackagedSmokeTests();
test(
  "packaged SQLite persists installed extension edits across restart",
  () =>
    verifySqliteApplication(async (home, run) => {
      const host = await startPackagedServe(home, sqliteEnv);
      try {
        await run(apiRequest(host.baseUrl, runtimeAuthorization(host.descriptor)));
      } finally {
        await stopProcess(host.child);
      }
    }),
  PACKAGED_TEST_TIMEOUT,
);
