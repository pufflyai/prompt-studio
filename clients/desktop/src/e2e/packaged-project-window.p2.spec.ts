import { expect } from "@playwright/test";
import { test } from "../testing/packaged-fixture";
import { allowPageClose } from "./lifecycle-actions";
import {
  createPackagedHome,
  disposePackagedApp,
  launchPackagedApp,
  type PackagedApp,
  readDescriptor,
  removePackagedHome,
  runPackagedCli,
  waitForExit,
} from "./packaged-app-helpers";
import { createPackagedProject, openPackagedProject, projectButton } from "./packaged-project-helpers";

test("keeps the second project running after the original window closes and restores the original after restart", async ({
  browserName: _browserName,
}) => {
  const home = createPackagedHome();
  let app: PackagedApp | null = null;
  try {
    app = await launchPackagedApp(home, { PSTDIO_DEFAULT_EXTENSIONS: "[]" });
    const first = await createPackagedProject(app, "Docs");
    const second = await createPackagedProject(app, "Agentic design");
    await openPackagedProject(app.page, second);
    await openPackagedProject(app.page, first);
    const firstPageUrl = app.page.url();
    const source = projectButton(app.page, first.name);
    await source.click({ button: "right" });
    await expect(app.page.getByRole("menuitem", { name: "Project settings" }).locator("svg")).toBeVisible();
    await expect(app.page.getByRole("menuitem", { name: `Close ${first.name}` })).toHaveCount(0);
    await app.page.getByRole("menuitem", { name: "Open in new window", exact: true }).click();
    // Each native window has a separate lifecycle page that can arrive before its workbench.
    const { page, runtime } = app;
    const findWorkbench = () =>
      page
        .context()
        .pages()
        .find((other) => other !== page && URL.parse(other.url())?.origin === runtime.origin);
    await expect.poll(findWorkbench).toBeDefined();
    const opened = findWorkbench()!;
    await expect(projectButton(opened, first.name)).toBeVisible();
    await expect(source).toBeVisible();
    await openPackagedProject(opened, second);
    await expect(source).toBeVisible();
    await expect(app.page).toHaveURL(firstPageUrl);
    expect(await runPackagedCli(home, ["serve"])).toMatchObject({ exitCode: 0 });
    const runtimeBeforeRelaunch = readDescriptor(home)!;
    await app.finishTrace();
    // Closing the native window is different from explicitly quitting the app.
    const { lifecyclePage } = app;
    await allowPageClose(lifecyclePage, () => lifecyclePage.evaluate(() => window.close()));
    await expect.poll(() => page.isClosed()).toBe(true);
    await expect(projectButton(opened, second.name)).toBeVisible();
    await allowPageClose(opened, () => opened.evaluate(() => void window.promptStudioDesktop.quitApp()));
    await waitForExit(app.child);
    await app.browser.close();
    app = await launchPackagedApp(home);
    await expect(app.page).toHaveURL(firstPageUrl);
    await expect(projectButton(app.page, first.name)).toBeVisible();
    expect(readDescriptor(home)).toMatchObject({
      instanceId: runtimeBeforeRelaunch.instanceId,
      pid: runtimeBeforeRelaunch.pid,
    });
    expect(app.browser.contexts()[0].pages()).toHaveLength(2);
  } finally {
    await disposePackagedApp(app);
    await removePackagedHome(home);
  }
});
