import { expect, test } from "bun:test";
import { buildPlaywrightEnv } from "./run-playwright";

test("isolates Playwright from short and legacy runtime settings in the developer shell", () => {
  const env: NodeJS.ProcessEnv = buildPlaywrightEnv(
    { PATH: "/bin", PST_STORAGE_PATH: "/private", pst_db_path: "/private/db", PSTDIO_API_TOKEN: "private" },
    { apiPort: 3001, dashboardPort: 3002 },
    "fixture",
  );
  expect(env).toEqual({ PATH: "/bin", E2E_API_PORT: "3001", E2E_DASHBOARD_PORT: "3002", E2E_RUN_ID: "fixture" });
});
