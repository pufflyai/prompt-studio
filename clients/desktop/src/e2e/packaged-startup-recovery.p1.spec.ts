import { readFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { expect } from "@playwright/test";
import { test } from "../testing/packaged-fixture";
import { resumeProcess, suspendProcess } from "../testing/suspend-process";
import { waitForWorkbenchPage } from "./desktop-pages";
import { allowPageClose } from "./lifecycle-actions";
import {
  createPackagedHome,
  disposePackagedApp,
  launchPackagedApp,
  launchPackagedWindow,
  type PackagedWindow,
  readDescriptor,
  removePackagedHome,
  runPackagedCli,
  waitForDescriptor,
  waitForExit,
} from "./packaged-app-helpers";
import { crashPackagedRuntime, waitForAutomaticRecovery } from "./packaged-runtime-recovery";

// Startup recovery does not use an agent harness.
const recoveryEnvironment = { PSTDIO_DEFAULT_EXTENSIONS: "[]" };

// Intel macOS needs extra time for the startup and cleanup in both recovery journeys.
if (process.platform === "darwin" && process.arch === "x64") test.describe.configure({ timeout: 120_000 });

test("keeps waiting for a slow runtime and opens automatically without replacing its owner", async ({
  browserName: _browserName,
}, testInfo) => {
  const home = createPackagedHome();
  let app: PackagedWindow | null = null;
  let suspendedPid: number | null = null;
  try {
    expect(await runPackagedCli(home, ["serve"], recoveryEnvironment)).toMatchObject({ exitCode: 0 });
    const runtime = await waitForDescriptor(home);
    const descriptorPath = join(home, "runtime.json");
    const originalDescriptor = readFileSync(descriptorPath, "utf8");
    suspendProcess(runtime.pid);
    suspendedPid = runtime.pid;

    app = await launchPackagedWindow(home, recoveryEnvironment);
    await expect(app.lifecyclePage.getByRole("status")).toContainText("Opening Prompt Studio");
    // Exercise the prerendered notice before its client module has hydrated.
    await app.lifecyclePage.route(/\/assets\/hydrate-.*\.js$/, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 500));
      await route.continue();
    });
    await app.lifecyclePage.reload();
    await expect(app.lifecyclePage.getByRole("status")).toContainText("Opening Prompt Studio");
    const copyLogs = app.lifecyclePage
      .getByRole("status")
      .getByRole("button", { name: "Copy diagnostics", exact: true });
    const slowMessage = app.lifecyclePage.getByText("This is taking longer than usual", { exact: true });
    // The notice is prerendered. Advancing a paused clock before hydration can
    // finish before React installs its timer, so observe the real notice interval.
    await delay(9_000);
    await expect(copyLogs).not.toBeVisible();
    await expect(slowMessage).not.toBeVisible();
    await delay(2_000);
    await expect(copyLogs).toBeVisible();
    await expect(slowMessage).toBeVisible();
    await expect(app.lifecyclePage.getByRole("status")).toHaveCount(1);
    await expect(app.lifecyclePage.getByRole("alert")).toHaveCount(0);
    await copyLogs.click();
    await expect(copyLogs).toHaveText("Copied");
    expect(await app.lifecyclePage.evaluate(() => window.promptStudioDesktop.getStartupState())).toMatchObject({
      kind: "starting",
    });
    expect(readFileSync(descriptorPath, "utf8")).toBe(originalDescriptor);
    expect(app.browser.contexts()[0]?.pages()).toHaveLength(1);
    expect(await app.lifecyclePage.content()).not.toContain(runtime.token);
    await testInfo.attach("desktop-slow-startup", {
      body: await app.lifecyclePage.screenshot(),
      contentType: "image/png",
    });

    resumeProcess(runtime.pid);
    suspendedPid = null;
    const workbench = await waitForWorkbenchPage(app.lifecyclePage, runtime.origin);
    await expect(workbench.locator("#root")).not.toBeEmpty();
    expect(readDescriptor(home)).toEqual(runtime);
    expect(app.browser.contexts()[0]?.pages()).toHaveLength(2);

    await app.finishTrace();
    const close = runPackagedCli(home, ["close"]);
    await waitForExit(app.child);
    expect(await close).toMatchObject({ exitCode: 0 });
    expect(readDescriptor(home)).toBeNull();
  } finally {
    if (suspendedPid !== null) resumeProcess(suspendedPid);
    await disposePackagedApp(app);
    await removePackagedHome(home);
  }
});

test("quits from recovery after the runtime crashes", async () => {
  const home = createPackagedHome();
  let app: PackagedWindow | null = null;
  try {
    const launched = await launchPackagedApp(home, recoveryEnvironment);
    app = launched;
    crashPackagedRuntime(launched.runtime.pid);
    await waitForAutomaticRecovery(launched);
    process.kill(launched.runtime.pid, process.platform === "win32" ? undefined : "SIGKILL");
    await expect(app.lifecyclePage.getByRole("heading", { name: "Prompt Studio needs attention" })).toBeVisible();
    await expect(
      app.lifecyclePage.getByRole("alert").getByRole("button", { name: "Retry", exact: true }),
    ).toBeVisible();
    await expect(app.lifecyclePage.getByRole("button", { name: "Copy diagnostics", exact: true })).toBeVisible();

    await allowPageClose(launched.lifecyclePage, () =>
      launched.lifecyclePage.getByRole("button", { name: "Quit", exact: true }).click(),
    );

    await waitForExit(app.child);
  } finally {
    await disposePackagedApp(app);
    await removePackagedHome(home);
  }
});
