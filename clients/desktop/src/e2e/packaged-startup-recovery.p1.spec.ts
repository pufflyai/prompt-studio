import { expect } from "@playwright/test";
import { test } from "../testing/packaged-fixture";
import { allowPageClose } from "./lifecycle-actions";
import {
  createPackagedHome,
  disposePackagedApp,
  launchPackagedApp,
  type PackagedWindow,
  removePackagedHome,
  waitForExit,
} from "./packaged-app-helpers";
import { crashPackagedRuntime, waitForAutomaticRecovery } from "./packaged-runtime-recovery";

// Startup recovery does not use an agent harness.
const recoveryEnvironment = { PSTDIO_DEFAULT_EXTENSIONS: "[]" };

// Intel macOS needs extra time for the startup and cleanup.
const intelMac = process.platform === "darwin" && process.arch === "x64";
if (intelMac) test.describe.configure({ timeout: 120_000 });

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

    // On hosted Intel Macs both windows can close promptly while Electron still drains its processes.
    if (intelMac) {
      await expect
        .poll(() => launched.lifecyclePage.isClosed() && launched.page.isClosed(), { timeout: 10_000 })
        .toBe(true);
    }
    await waitForExit(app.child, intelMac ? 30_000 : undefined);
  } finally {
    await disposePackagedApp(app);
    await removePackagedHome(home);
  }
});
