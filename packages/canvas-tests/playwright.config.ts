import { defineConfig, devices } from "@playwright/test";
import { playwrightQuarantineSelection } from "pstdio-scripts/testing";

const previewUrl = `http://127.0.0.1:${process.env.CANVAS_PREVIEW_PORT ?? 43187}`;
const quarantine = process.env.E2E_TEST_LANE === "quarantine";
const discovery = process.env.CI_PLAN_BROWSER_DISCOVERY === "1";

export default defineConfig({
  testDir: "./src/ui",
  testMatch:
    process.env.TEST_PRIORITIES?.split(",").map((priority) => `**/*.${priority.toLowerCase()}.spec.ts`) ??
    "**/*.spec.ts",
  ...(discovery
    ? {}
    : playwrightQuarantineSelection("playwright-component", "packages/canvas-tests/src/ui", quarantine)),
  expect: { timeout: 5_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: !!process.env.CI,
  // A second Playwright launch must preserve stable traces until the worker uploads them.
  outputDir: quarantine ? "test-results/component-quarantine/artifacts" : "test-results",
  webServer: {
    command: "bun ../../extensions/canvas/scripts/serve-verification.ts",
    url: previewUrl,
    timeout: 60_000,
  },
  reporter: [
    ...(process.env.CI_PLAN_REPORTER ? [[process.env.CI_PLAN_REPORTER] as [string]] : []),
    [
      "html",
      { open: "never", outputFolder: quarantine ? "test-results/component-quarantine/html" : "playwright-report" },
    ],
    ["list"],
    ...(quarantine ? [["json", { outputFile: "test-results/component-quarantine/results.json" }] as const] : []),
  ],
  use: {
    baseURL: previewUrl,
    navigationTimeout: 60_000,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
