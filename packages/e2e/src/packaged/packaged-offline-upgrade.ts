import { existsSync } from "node:fs";
import { join } from "node:path";
import { runTestCommand } from "../scripts/run-test-command";

// For a stopped, disposable local fixture only. The released host never loads the old driver.
export const upgradePackagedFixture = async (home: string, deviceId: string) => {
  if (existsSync(join(home, ".pstdio-sqlite-home-v1"))) return;
  if (!deviceId || !existsSync(join(home, "pstdio.db", "PG_VERSION")))
    throw new Error("The stopped fixture has no recognized database or device identity");
  await runTestCommand(process.execPath, ["src/services/legacy-import/switch.fixture.ts", home, "complete", deviceId], {
    cwd: join(import.meta.dirname, "../../../pst-api"),
    env: { ...process.env, PSTDIO_HOME: home, PSTDIO_TEST_UPGRADE_PATH: undefined },
  });
};
