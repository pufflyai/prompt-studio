import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { _electron as electron, expect, type Page, test } from "@playwright/test";
import { startActiveRuntime } from "./active-runtime-fixture";
import { waitForLifecyclePage, waitForWorkbenchPage } from "./desktop-pages";
import { startElectronTrace } from "./electron-trace";
import { expectStartupWindowVisible } from "./startup-window";

const require = createRequire(import.meta.url);
const electronPath = require("electron") as string;
const appPath = resolve(import.meta.dirname, "../../dist/main.js");
const cleanup: Array<() => void | Promise<void>> = [];

const environment = (values: Record<string, string>) => {
  const result = Object.fromEntries(
    Object.entries({ ...process.env, ...values }).filter((entry): entry is [string, string] => entry[1] !== undefined),
  );
  delete result.ELECTRON_RUN_AS_NODE;
  return result;
};

const launchDesktop = async (home: string, traceName: string) => {
  const electronApp = await electron.launch({
    executablePath: electronPath,
    args: [appPath, `--user-data-dir=${join(home, "electron-user-data")}`],
    env: environment({ PSTDIO_HOME: home }),
  });
  const finishTrace = await startElectronTrace(electronApp.context(), traceName);
  cleanup.push(async () => {
    await finishTrace();
    await electronApp.evaluate(({ app }) => app.exit(0)).catch(() => {});
    await electronApp.close().catch(() => {});
  });
  return { electronApp, finishTrace };
};

const waitForReopenedWorkbenchPage = async (lifecycle: Page, origin: string) => {
  // The lifecycle renderer can keep showing the old alert after the failed page closes.
  await expect(lifecycle.getByRole("alert")).toBeHidden();
  return waitForWorkbenchPage(lifecycle, origin);
};

test.afterEach(async () => {
  for (const action of cleanup.reverse()) await action();
  cleanup.length = 0;
});

test("shows each quit confirmation over the workbench and recovers from refused shutdown", async () => {
  const { home, descriptor, shutdownForces } = await startActiveRuntime(cleanup, {
    refuseFirstForcedShutdown: true,
    holdDashboard: false,
  });
  const { electronApp, finishTrace } = await launchDesktop(home, "active-work");

  const lifecycle = await waitForLifecyclePage(electronApp.context());
  await expectStartupWindowVisible(electronApp, lifecycle);
  let window = await waitForWorkbenchPage(lifecycle, descriptor.origin);
  await expect(window.getByText("Owned Prompt Studio dashboard")).toBeVisible();

  // Occluded lifecycle renderers may stop receiving animation frames.
  await lifecycle.addInitScript(() => {
    globalThis.requestAnimationFrame = () => 0;
  });
  await lifecycle.reload();

  const desktopState = () =>
    window.evaluate(() => (globalThis as unknown as Window).promptStudioDesktop.getStartupState());
  const workbenchVisible = () =>
    electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].contentView.children[0].getVisible());
  // The dashboard renders the quit dialog from the state the workbench receives.
  const expectConfirmationInWorkbench = async () => {
    await expect.poll(desktopState).toMatchObject({ kind: "confirming_active_work" });
    expect(await workbenchVisible()).toBe(true);
    await expect(lifecycle.getByRole("main")).toHaveCount(0);
  };
  await window.evaluate(() => {
    const target = globalThis as unknown as Window & { receivedStates: string[] };
    target.receivedStates = [];
    target.promptStudioDesktop.onStartupState((state) => target.receivedStates.push(state.kind));
  });

  await window.getByRole("textbox", { name: "Draft" }).fill("Unsaved work");
  await electronApp.evaluate(({ app }) => app.quit());
  await expectConfirmationInWorkbench();
  expect(await window.evaluate(() => (globalThis as unknown as { receivedStates: string[] }).receivedStates)).toContain(
    "confirming_active_work",
  );
  expect(await electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1);
  await window.evaluate(() => (globalThis as unknown as Window).promptStudioDesktop.cancelQuit());
  await expect.poll(desktopState).toMatchObject({ kind: "workbench" });
  await expect(window.getByRole("textbox", { name: "Draft" })).toHaveValue("Unsaved work");
  expect(shutdownForces).toEqual([false]);

  await window.evaluate(() => (globalThis as unknown as Window).promptStudioDesktop.openWindow({ projectId: "other" }));
  const nativeWindowIds = () =>
    electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map(({ id }) => id));
  const beforeQuit = await nativeWindowIds();
  expect(beforeQuit).toHaveLength(2);
  await electronApp.evaluate(({ app }) => app.quit());
  await expectConfirmationInWorkbench();
  void window.evaluate(() => (globalThis as unknown as Window).promptStudioDesktop.confirmQuit());
  await expect(lifecycle.getByRole("alert")).toBeVisible();
  expect(await nativeWindowIds()).toHaveLength(2);
  await electronApp.evaluate(({ BrowserWindow }, id) => BrowserWindow.fromId(id)?.close(), Math.max(...beforeQuit));
  await expect.poll(nativeWindowIds).toHaveLength(1);
  expect(await workbenchVisible()).toBe(false);
  expect(
    await electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].contentView.children.length),
  ).toBe(1);

  // This renderer deliberately has no animation frames; keyboard activation needs no frame-stability wait.
  await lifecycle.getByRole("button", { name: "Quit", exact: true }).press("Enter");
  await expectConfirmationInWorkbench();
  await window.evaluate(() => (globalThis as unknown as Window).promptStudioDesktop.cancelQuit());
  await expect.poll(desktopState).toMatchObject({ kind: "workbench" });

  // A dashboard-wide render failure uses the same recovery screen as a crashed renderer.
  await window.evaluate(() =>
    (globalThis as unknown as Window).promptStudioDesktop.reportWorkbenchError({
      message: "Fixture dashboard render failed",
    }),
  );
  await expect(lifecycle.getByRole("alert")).toBeVisible();
  expect(await workbenchVisible()).toBe(false);
  const quitReplacement = window.waitForEvent("close");
  await electronApp.evaluate(({ app }) => app.quit());
  await quitReplacement;
  window = await waitForReopenedWorkbenchPage(lifecycle, descriptor.origin);
  await expect.poll(desktopState).toMatchObject({ kind: "confirming_active_work" });
  await window.evaluate(() => (globalThis as unknown as Window).promptStudioDesktop.cancelQuit());
  await expect.poll(desktopState).toMatchObject({ kind: "workbench" });
  await window.evaluate(() =>
    (globalThis as unknown as Window).promptStudioDesktop.reportWorkbenchError({
      message: "Fixture root failed again",
    }),
  );
  await expect(lifecycle.getByRole("alert")).toBeVisible();
  const retryReplacement = window.waitForEvent("close");
  await lifecycle.getByRole("button", { name: "Retry", exact: true }).press("Enter");
  await retryReplacement;
  window = await waitForReopenedWorkbenchPage(lifecycle, descriptor.origin);
  await expect.poll(desktopState).toMatchObject({ kind: "workbench" });
  expect(await workbenchVisible()).toBe(true);

  // A crashed workbench exposes recovery in the lifecycle renderer. Retry and Quit can both reopen it.
  // Playwright cannot drive a page after its renderer crashes, so read the new page from main.
  const workbenchContents = (script: string) =>
    electronApp.evaluate(
      ({ webContents }, [origin, source]) => {
        const contents = webContents.getAllWebContents().find((candidate) => candidate.getURL().startsWith(origin));
        if (!contents || contents.isCrashed() || contents.isLoading()) return null;
        return contents.executeJavaScript(source);
      },
      [descriptor.origin, script] as const,
    );
  const crashWorkbench = () =>
    electronApp.evaluate(async ({ webContents }, origin) => {
      const contents = webContents.getAllWebContents().find((candidate) => candidate.getURL().startsWith(origin));
      if (!contents) throw new Error("No workbench renderer to crash");
      await new Promise<void>((resolve) => {
        contents.once("render-process-gone", () => resolve());
        contents.forcefullyCrashRenderer();
      });
    }, descriptor.origin);
  await crashWorkbench();
  await expect(lifecycle.getByRole("alert")).toBeVisible();
  const retryWorkbench = lifecycle.getByRole("button", { name: "Retry", exact: true });
  await expect(retryWorkbench).toBeVisible();
  expect(await workbenchVisible()).toBe(false);
  await retryWorkbench.press("Enter");
  await expect
    .poll(() => workbenchContents("promptStudioDesktop.getStartupState().then((state) => state.kind)"))
    .toBe("workbench");
  expect(await workbenchContents("document.body.innerText")).toContain("Owned Prompt Studio dashboard");
  expect(await workbenchVisible()).toBe(true);

  await crashWorkbench();
  await expect(retryWorkbench).toBeVisible();
  await electronApp.evaluate(({ app }) => app.quit());
  await expect
    .poll(() => workbenchContents("promptStudioDesktop.getStartupState().then((state) => state.kind)"))
    .toBe("confirming_active_work");
  expect(await workbenchContents("document.body.innerText")).toContain("Owned Prompt Studio dashboard");
  expect(await workbenchVisible()).toBe(true);
  await expect(lifecycle.getByRole("main")).toHaveCount(0);
  expect(
    await electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].contentView.children.length),
  ).toBe(1);

  await finishTrace();
  const closed = electronApp.waitForEvent("close");
  void workbenchContents("promptStudioDesktop.confirmQuit()").catch(() => {});
  await closed;

  expect(shutdownForces).toEqual([false, false, true, false, false, false, true]);
});

const startupState = (page: Page) =>
  page.evaluate(() => (globalThis as unknown as Window).promptStudioDesktop.getStartupState());

// Critical risk: a late dashboard load must not cover recovery after a startup error.
test("keeps startup render failures in the existing recovery screen after the dashboard finishes loading", async () => {
  const runtime = await startActiveRuntime(cleanup, { refuseFirstForcedShutdown: false, holdDashboard: true });
  const { electronApp } = await launchDesktop(runtime.home, "dashboard-startup-recovery");
  const lifecycle = await waitForLifecyclePage(electronApp.context());
  await runtime.dashboardRequested;
  const findWorkbench = () =>
    electronApp
      .context()
      .pages()
      .find((page) => page.url().startsWith(runtime.descriptor.origin));
  await expect.poll(findWorkbench).toBeDefined();
  const window = findWorkbench()!;
  await window.evaluate(() =>
    (globalThis as unknown as Window).promptStudioDesktop.reportWorkbenchError({
      message: "Fixture startup render failed",
    }),
  );
  const recoveryAlert = lifecycle.getByRole("alert");
  await expect(recoveryAlert).toBeVisible();
  // Retry replaces the failed page, which keeps the runtime origin until it closes.
  await Promise.all([
    window.waitForEvent("close"),
    lifecycle.getByRole("button", { name: "Retry", exact: true }).press("Enter"),
  ]);
  await expect
    .poll(async () => ({ requests: runtime.dashboardRequests(), state: await startupState(lifecycle) }))
    .toMatchObject({ requests: 2 });
  // Keep the replacement dashboard loading until the lifecycle renderer leaves recovery.
  await expect(recoveryAlert).toBeHidden();
  runtime.releaseDashboard();
  const reopened = await waitForWorkbenchPage(lifecycle, runtime.descriptor.origin);
  await expect(reopened.getByText("Owned Prompt Studio dashboard")).toBeVisible();
  await expect.poll(() => startupState(reopened)).toMatchObject({ kind: "workbench" });
});

// Critical risk: a failed replacement must not cover Recovery while quitting with active work.
test("keeps recovery visible when the quit confirmation replacement fails during loading", async () => {
  const runtime = await startActiveRuntime(cleanup, { refuseFirstForcedShutdown: false, holdDashboard: false });
  const { electronApp } = await launchDesktop(runtime.home, "quit-confirmation-load-recovery");
  const lifecycle = await waitForLifecyclePage(electronApp.context());
  const window = await waitForWorkbenchPage(lifecycle, runtime.descriptor.origin);
  await window.evaluate(() =>
    (globalThis as unknown as Window).promptStudioDesktop.reportWorkbenchError({ message: "Fixture root failed" }),
  );
  await expect(lifecycle.getByRole("alert")).toBeVisible();
  // Record an unexpected native fallback without leaving a modal open during teardown.
  const nativePrompts = await electronApp.evaluateHandle(({ dialog }) => {
    const messages: string[] = [];
    dialog.showMessageBox = (async (...args: unknown[]) => {
      messages.push((args.at(-1) as { message: string }).message);
      return { response: 0, checkboxChecked: false };
    }) as typeof dialog.showMessageBox;
    return messages;
  });
  runtime.holdDashboard();
  try {
    const replaced = window.waitForEvent("close");
    await electronApp.evaluate(({ app }) => app.quit());
    await replaced;
    const findReplacement = () =>
      electronApp
        .context()
        .pages()
        .find((page) => page.url().startsWith(runtime.descriptor.origin));
    await expect.poll(findReplacement).toBeDefined();
    const replacement = findReplacement()!;
    await expect.poll(() => startupState(lifecycle)).toMatchObject({ kind: "confirming_active_work" });
    await replacement.evaluate(() =>
      (globalThis as unknown as Window).promptStudioDesktop.reportWorkbenchError({
        message: "Fixture replacement failed",
      }),
    );
    expect(await nativePrompts.jsonValue()).toEqual([]);
    await expect(lifecycle.getByRole("alert")).toBeVisible();
  } finally {
    runtime.releaseDashboard();
  }
  await expect
    .poll(() =>
      electronApp.evaluate(
        ({ webContents }, origin) =>
          webContents
            .getAllWebContents()
            .filter((contents) => contents.getURL().startsWith(origin))
            .every((contents) => !contents.isLoading()),
        runtime.descriptor.origin,
      ),
    )
    .toBe(true);
  expect(
    await electronApp.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].contentView.children[0].getVisible(),
    ),
  ).toBe(false);
  await expect.poll(() => startupState(lifecycle)).toMatchObject({ kind: "recovery" });
  // Retry replaces the failed confirmation page, which keeps the runtime origin until it closes.
  const failedPages = electronApp
    .context()
    .pages()
    .filter((page) => URL.parse(page.url())?.origin === runtime.descriptor.origin);
  expect(failedPages).toHaveLength(1);
  await Promise.all([
    ...failedPages.map((page) => page.waitForEvent("close")),
    lifecycle.getByRole("button", { name: "Retry", exact: true }).press("Enter"),
  ]);
  const reopened = await waitForReopenedWorkbenchPage(lifecycle, runtime.descriptor.origin);
  await expect.poll(() => startupState(reopened)).toMatchObject({ kind: "workbench" });
  expect(runtime.shutdownForces).toEqual([false]);
});

// Critical risk: the entry script can fail before the dashboard installs React error handling.
test("uses existing recovery when the dashboard bundle fails and retries the dashboard", async () => {
  const runtime = await startActiveRuntime(cleanup, {
    refuseFirstForcedShutdown: false,
    holdDashboard: false,
    failDashboardBundle: true,
  });
  const { electronApp } = await launchDesktop(runtime.home, "dashboard-bundle-recovery");
  const lifecycle = await waitForLifecyclePage(electronApp.context());
  await expect.poll(() => startupState(lifecycle)).toMatchObject({ kind: "recovery" });
  await expect(lifecycle.getByRole("alert")).toBeVisible();
  runtime.restoreDashboardBundle();
  // The failed page still has the right origin while Retry replaces it.
  const failedPages = electronApp
    .context()
    .pages()
    .filter((page) => URL.parse(page.url())?.origin === runtime.descriptor.origin);
  await Promise.all([
    ...failedPages.map((page) => page.waitForEvent("close")),
    lifecycle.getByRole("button", { name: "Retry", exact: true }).press("Enter"),
  ]);
  const window = await waitForReopenedWorkbenchPage(lifecycle, runtime.descriptor.origin);
  await expect(window.getByText("Owned Prompt Studio dashboard")).toBeVisible();
  await expect.poll(() => startupState(window)).toMatchObject({ kind: "workbench" });
});

test("keeps the first workbench load when a quit arrives while it loads", async () => {
  const runtime = await startActiveRuntime(cleanup, { refuseFirstForcedShutdown: false, holdDashboard: true });
  const { electronApp } = await launchDesktop(runtime.home, "active-work-loading");
  const lifecycle = await waitForLifecyclePage(electronApp.context());
  await runtime.dashboardRequested;

  try {
    await expect
      .poll(() =>
        electronApp
          .context()
          .pages()
          .some((page) => page.url().startsWith(runtime.descriptor.origin)),
      )
      .toBe(true);
    await electronApp.evaluate(({ app }) => app.quit());
    await expect
      .poll(async () => {
        const state = await startupState(lifecycle);
        if (state.kind === "recovery") console.info("Recovery during first workbench load", state.error);
        return state;
      })
      .toMatchObject({ kind: "confirming_active_work" });
    expect(
      await electronApp.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0].contentView.children[0].getVisible(),
      ),
    ).toBe(false);
  } finally {
    runtime.releaseDashboard();
  }
  const window = await waitForWorkbenchPage(lifecycle, runtime.descriptor.origin);

  await expect(window.getByText("Owned Prompt Studio dashboard")).toBeVisible();
  await expect.poll(() => startupState(window)).toMatchObject({ kind: "confirming_active_work" });
  expect(
    await electronApp.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].contentView.children[0].getVisible(),
    ),
  ).toBe(true);
  await window.evaluate(() => (globalThis as unknown as Window).promptStudioDesktop.cancelQuit());
  await expect.poll(() => startupState(window)).toMatchObject({ kind: "workbench" });
  expect(runtime.shutdownForces).toEqual([false]);
});

test("asks with a native dialog when the person quits again during confirmation", async () => {
  const runtime = await startActiveRuntime(cleanup, { refuseFirstForcedShutdown: false, holdDashboard: false });
  const { electronApp, finishTrace } = await launchDesktop(runtime.home, "active-work-native");
  const lifecycle = await waitForLifecyclePage(electronApp.context());
  const window = await waitForWorkbenchPage(lifecycle, runtime.descriptor.origin);
  await expect(window.getByText("Owned Prompt Studio dashboard")).toBeVisible();
  await electronApp.evaluate(({ dialog }) => {
    const target = globalThis as typeof globalThis & { messageBoxes: string[]; nextResponse: number };
    target.messageBoxes = [];
    target.nextResponse = 0;
    dialog.showMessageBox = (async (...args: unknown[]) => {
      target.messageBoxes.push((args.at(-1) as { message: string }).message);
      return { response: target.nextResponse, checkboxChecked: false };
    }) as typeof dialog.showMessageBox;
  });
  const messageBoxes = () =>
    electronApp.evaluate(() => (globalThis as typeof globalThis & { messageBoxes: string[] }).messageBoxes);

  // This test dashboard renders no quit dialog, like a dashboard that failed to load.
  await electronApp.evaluate(({ app }) => app.quit());
  await expect.poll(() => startupState(window)).toMatchObject({ kind: "confirming_active_work" });
  await electronApp.evaluate(({ app }) => app.quit());
  await expect.poll(() => startupState(window)).toMatchObject({ kind: "workbench" });
  expect(await messageBoxes()).toEqual(["Active work is still running"]);

  await electronApp.evaluate(({ app }) => app.quit());
  await expect.poll(() => startupState(window)).toMatchObject({ kind: "confirming_active_work" });
  await electronApp.evaluate(() => {
    (globalThis as typeof globalThis & { nextResponse: number }).nextResponse = 1;
  });
  await finishTrace();
  const closed = electronApp.waitForEvent("close");
  await electronApp.evaluate(({ app }) => app.quit()).catch(() => {});
  await closed;
  expect(runtime.shutdownForces).toEqual([false, false, true]);
});
