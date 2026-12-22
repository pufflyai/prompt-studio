import { linkSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect } from "@playwright/test";
import { test } from "../testing/packaged-fixture";
import { waitForWorkbenchPage } from "./desktop-pages";
import {
  createPackagedHome,
  disposePackagedApp,
  launchPackagedRecovery,
  type PackagedWindow,
  readDescriptor,
  removePackagedHome,
  runPackagedCli,
  waitForDescriptor,
  waitForExit,
} from "./packaged-app-helpers";

// Database ownership and recovery do not use an agent harness.
const recoveryEnvironment = { PSTDIO_DEFAULT_EXTENSIONS: "[]" };

test("explains a database ownership conflict and retries after its owner stops", async ({
  browserName: _browserName,
}, testInfo) => {
  // This journey covers the owner's startup, the desktop recovery screen, and a second desktop startup.
  test.setTimeout(60_000);
  const ownerHome = createPackagedHome();
  const desktopHome = createPackagedHome();
  let app: PackagedWindow | null = null;
  try {
    expect(await runPackagedCli(ownerHome, ["serve"], recoveryEnvironment)).toMatchObject({ exitCode: 0 });
    const owner = await waitForDescriptor(ownerHome);
    // Share only the locked inode. Both processes keep independent runtime descriptors.
    linkSync(join(ownerHome, "app.db.writer-lock"), join(desktopHome, "app.db.writer-lock"));
    app = await launchPackagedRecovery(desktopHome, recoveryEnvironment);
    await expect(app.lifecyclePage.getByRole("alert")).toBeVisible();
    await testInfo.attach("database-ownership-recovery", {
      body: await app.lifecyclePage.screenshot(),
      contentType: "image/png",
    });
    expect(await app.lifecyclePage.evaluate(() => window.promptStudioDesktop.getStartupState())).toMatchObject({
      kind: "recovery",
      error: { code: "database_ownership_conflict" },
    });
    expect(readDescriptor(desktopHome)).toBeNull();
    expect(readDescriptor(ownerHome)).toEqual(owner);
    expect(
      (await fetch(`${owner.origin}/runtime/ready`, { headers: { authorization: `Bearer ${owner.token}` } })).ok,
    ).toBe(true);

    const previousRecovery = await app.lifecyclePage.getByRole("alert").elementHandle();
    expect(await runPackagedCli(ownerHome, ["close"])).toMatchObject({ exitCode: 0 });
    await app.lifecyclePage.getByRole("button", { name: "Retry", exact: true }).click();
    await previousRecovery!.waitForElementState("hidden");
    const replacement = await waitForDescriptor(desktopHome);
    const workbench = await waitForWorkbenchPage(app.lifecyclePage, replacement.origin);
    await expect(workbench.locator("#root")).not.toBeEmpty();

    await app.finishTrace();
    const close = runPackagedCli(desktopHome, ["close"]);
    await waitForExit(app.child);
    expect(await close).toMatchObject({ exitCode: 0 });
  } finally {
    await disposePackagedApp(app);
    await removePackagedHome(desktopHome);
    await removePackagedHome(ownerHome);
  }
});

test("keeps a damaged SQLite database intact and retries after it is restored", async ({
  browserName: _browserName,
}, testInfo) => {
  const home = createPackagedHome();
  let app: PackagedWindow | null = null;
  try {
    expect(await runPackagedCli(home, ["serve"], recoveryEnvironment)).toMatchObject({ exitCode: 0 });
    expect(await runPackagedCli(home, ["close"])).toMatchObject({ exitCode: 0 });
    const databasePath = join(home, "app.db");
    const originalDatabase = readFileSync(databasePath);
    const damagedDatabase = Buffer.alloc(originalDatabase.length, 0xff);
    writeFileSync(databasePath, damagedDatabase);

    app = await launchPackagedRecovery(home, recoveryEnvironment);
    await expect(app.lifecyclePage.getByRole("alert")).toBeVisible();
    await testInfo.attach("damaged-database-recovery", {
      body: await app.lifecyclePage.screenshot(),
      contentType: "image/png",
    });
    expect(await app.lifecyclePage.evaluate(() => window.promptStudioDesktop.getStartupState())).toMatchObject({
      kind: "recovery",
      error: { code: "database_recovery_failure" },
    });
    expect(readFileSync(databasePath)).toEqual(damagedDatabase);
    const failedRuntime = readDescriptor(home);
    if (failedRuntime) expect(() => process.kill(failedRuntime.pid, 0)).toThrow();

    const previousRecovery = await app.lifecyclePage.getByRole("alert").elementHandle();
    writeFileSync(databasePath, originalDatabase);
    await app.lifecyclePage.getByRole("button", { name: "Retry", exact: true }).click();
    await previousRecovery!.waitForElementState("hidden");
    const replacement = await waitForDescriptor(home, (runtime) => runtime.instanceId !== failedRuntime?.instanceId);
    const workbench = await waitForWorkbenchPage(app.lifecyclePage, replacement.origin);
    await expect(workbench.locator("#root")).not.toBeEmpty();

    await app.finishTrace();
    const close = runPackagedCli(home, ["close"]);
    await waitForExit(app.child);
    expect(await close).toMatchObject({ exitCode: 0 });
  } finally {
    await disposePackagedApp(app);
    await removePackagedHome(home);
  }
});
