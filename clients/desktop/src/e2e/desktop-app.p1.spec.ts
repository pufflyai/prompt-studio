import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createServer, type ServerResponse } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { type ElectronApplication, _electron as electron, expect, type Page, test } from "@playwright/test";
import type { RuntimeDescriptor } from "pstdio/runtime";
import { removeTestDirectory } from "../testing/remove-test-directory";
import { expectClipboardPermissions } from "./clipboard-permissions";
import { waitForLifecyclePage, waitForWorkbenchPage } from "./desktop-pages";
import { startElectronTrace } from "./electron-trace";
import { focusWorkbench } from "./focus-workbench";
import { expectNativeNotifications } from "./native-notifications";
import { expectNativeWindowActions } from "./native-window-actions";

const require = createRequire(import.meta.url);
const electronPath = require("electron") as string;
const appPath = resolve(import.meta.dirname, "../../dist/main.js");
const roots: string[] = [];

const environment = (values: Record<string, string>) => {
  const result = Object.fromEntries(
    Object.entries({ ...process.env, ...values }).filter((entry): entry is [string, string] => entry[1] !== undefined),
  );
  delete result.ELECTRON_RUN_AS_NODE;
  return result;
};

const createHome = () => {
  const home = mkdtempSync(join(tmpdir(), "pstdio-desktop-e2e-"));
  roots.push(home);
  return home;
};

test.afterEach(async () => {
  for (const root of roots) await removeTestDirectory(root);
  roots.length = 0;
});

const desktopPublicMethods = [
  "cancelQuit",
  "checkForUpdates",
  "chooseFolder",
  "confirmProjectWindow",
  "confirmQuit",
  "copyDiagnostics",
  "exportDiagnostics",
  "getAppInfo",
  "getPerformanceMonitoring",
  "getPerformanceRecordings",
  "getPerformanceSnapshot",
  "getProjectTabs",
  "getStartupAppearance",
  "getStartupState",
  "getUpdateChannel",
  "getWorkbenchState",
  "notifications",
  "onCommand",
  "onResourceLink",
  "onStartupAppearance",
  "onStartupState",
  "onUpdateNotice",
  "onWorkbenchItemChanged",
  "openLogs",
  "openWindow",
  "quitApp",
  "releasePerformanceCapture",
  "reportRendererState",
  "reportSlowFrames",
  "reportWorkbenchError",
  "restartToInstallUpdate",
  "retainPerformanceCapture",
  "retryRuntime",
  "revealInFinder",
  "saveFile",
  "setPerformanceMonitoring",
  "setProjectTabs",
  "setStartupAppearance",
  "setUpdateChannel",
  "setWorkbenchItem",
  "takeResourceLink",
  "takeUpdateNotice",
  "takeWindowLaunch",
];

const expectFileManagerReveal = (electronApp: ElectronApplication, window: Page, path: string) =>
  test.step("reveals a local file from the workbench through the native file manager", async () => {
    writeFileSync(path, "Report");
    await electronApp.evaluate(({ shell }) => {
      const revealed: string[] = [];
      const showItemInFolder = shell.showItemInFolder;
      Reflect.set(globalThis, "finishFileReveal", () => {
        shell.showItemInFolder = showItemInFolder;
        return revealed;
      });
      shell.showItemInFolder = (target) => {
        revealed.push(target);
      };
    });
    const reveal = (target: string) => (globalThis as unknown as Window).promptStudioDesktop.revealInFinder(target);
    let revealed: string[];
    try {
      await expect(window.evaluate(reveal, "report.md")).rejects.toThrow("A valid absolute path is required.");
      await window.evaluate(reveal, path.replaceAll("\\", "/"));
    } finally {
      revealed = await electronApp.evaluate(() => Reflect.get(globalThis, "finishFileReveal")());
    }
    expect(revealed).toEqual([path]);
  });

const expectSharedPreferences = (window: Page, page: Page) =>
  test.step("shares concurrent preference changes across workbench windows", async () => {
    const key = "dashboard-wb2:preferences:global";
    const observePreferences = (key: string) => {
      (globalThis as unknown as Window).promptStudioDesktop.onWorkbenchItemChanged((changedKey, value) => {
        if (changedKey === key) document.documentElement.dataset.testPreferences = value ?? "";
      });
    };
    await Promise.all([window.evaluate(observePreferences, key), page.evaluate(observePreferences, key)]);
    const updatePreference = ({ key, property, value }: { key: string; property: string; value: string }) =>
      (globalThis as unknown as Window).promptStudioDesktop.setWorkbenchItem(
        key,
        JSON.stringify({ [property]: value }),
        property,
      );
    await Promise.all([
      window.evaluate(updatePreference, { key, property: "theme", value: "dark" }),
      page.evaluate(updatePreference, { key, property: "locale", value: "fr" }),
    ]);
    const readPreferences = () => JSON.parse(document.documentElement.dataset.testPreferences ?? "{}");
    for (const workbench of [window, page]) {
      await expect.poll(() => workbench.evaluate(readPreferences)).toEqual({ theme: "dark", locale: "fr" });
    }
  });

test("loads the existing runtime in a sandboxed window and detaches on quit", async () => {
  const token = "desktop-e2e-secret";
  const eventResponses = new Set<ServerResponse>();
  const dashboardRequested = Promise.withResolvers<void>();
  const dashboardResponse = Promise.withResolvers<void>();
  let authenticatedReady = false;
  const server = createServer((request, response) => {
    if (request.url === "/runtime/ready") {
      if (request.headers.authorization !== `Bearer ${token}`) {
        response.writeHead(401).end();
        return;
      }
      authenticatedReady = true;
      response.setHeader("content-type", "application/json");
      response.end(
        JSON.stringify({ ok: true, protocolVersion: 1, instanceId: "runtime-e2e", ownerType: "persistent" }),
      );
      return;
    }
    if (request.url === "/runtime/browser-login") {
      if (request.headers.authorization !== `Bearer ${token}`) {
        response.writeHead(401).end();
        return;
      }
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify({ url: `http://${request.headers.host}/#browser-login=fixture-code` }));
      return;
    }
    if (request.url === "/runtime/events") {
      if (request.headers.authorization !== `Bearer ${token}`) {
        response.writeHead(401).end();
        return;
      }
      response.setHeader("content-type", "text/event-stream");
      response.write(": connected\n\n");
      eventResponses.add(response);
      response.on("close", () => eventResponses.delete(response));
      return;
    }
    if (request.url === "/v1/extensions/webviews/token/radar/digest/runtime") {
      response.setHeader("content-type", "text/html");
      response.end(`<!doctype html><body><script>
        const button = document.createElement("button");
        button.textContent = "Copy extension draft";
        button.onclick = async () => {
          button.textContent = "Copying extension draft";
          try {
            await navigator.clipboard.writeText("Extension draft");
            button.textContent = "Copied extension draft";
          } catch (error) {
            button.textContent = String(error);
          }
        };
        document.body.append(button);
      </script>`);
      return;
    }
    response.setHeader("content-type", "text/html");
    response.write("<!doctype html><html><body>");
    dashboardRequested.resolve();
    void dashboardResponse.promise.then(() =>
      response.end(
        '<main id="root">Existing Prompt Studio dashboard<textarea aria-label="Draft"></textarea></main></body></html>',
      ),
    );
  });
  await new Promise<void>((resolveListen) => server.listen(0, "127.0.0.1", resolveListen));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Electron test runtime did not bind a port");
  const home = createHome();
  mkdirSync(home, { recursive: true });
  const descriptor: RuntimeDescriptor = {
    schemaVersion: 1,
    protocolVersion: 1,
    pid: process.pid,
    instanceId: "runtime-e2e",
    ownerType: "persistent",
    origin: `http://127.0.0.1:${address.port}`,
    token,
    appVersion: "0.25.2",
    startedAt: new Date().toISOString(),
  };
  writeFileSync(join(home, "runtime.json"), JSON.stringify(descriptor));

  const launchEnvironment = environment({ PSTDIO_HOME: home });
  const electronApp = await electron.launch({
    executablePath: electronPath,
    args: [appPath, `--user-data-dir=${join(home, "electron-user-data")}`],
    env: launchEnvironment,
  });
  const finishTrace = await startElectronTrace(electronApp.context(), "attached-runtime");
  try {
    const lifecycle = await waitForLifecyclePage(electronApp.context());
    await dashboardRequested.promise;
    expect(
      await lifecycle.evaluate(() => (globalThis as unknown as Window).promptStudioDesktop.getStartupState()),
    ).toMatchObject({
      kind: "starting",
    });
    dashboardResponse.resolve();
    const window = await test.step("accepts the workbench browser-login fragment", async () => {
      const workbench = await waitForWorkbenchPage(lifecycle, descriptor.origin);
      expect(new URL(workbench.url()).hash).toBe("#browser-login=fixture-code");
      return workbench;
    });
    await expect(window.getByText("Existing Prompt Studio dashboard")).toBeVisible();
    expect(await electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.isVisible())).toBe(true);
    await expect
      .poll(() => window.evaluate(() => (globalThis as unknown as Window).promptStudioDesktop.getStartupState()))
      .toMatchObject({ kind: "workbench" });
    expect(await window.evaluate(() => document.cookie)).toBe("");
    expect(await window.evaluate(() => typeof process)).toBe("undefined");
    expect(authenticatedReady).toBe(true);
    await focusWorkbench(electronApp, window);
    await expectClipboardPermissions(electronApp, window);
    await expectNativeWindowActions(electronApp, window, lifecycle);
    await expectFileManagerReveal(electronApp, window, join(home, "Local report.md"));
    await test.step("keeps the workbench viewport inside the resized native content", async () => {
      for (const size of [
        { width: 1600, height: 1000 },
        { width: 800, height: 560 },
      ]) {
        const contentSize = await electronApp.evaluate(({ BrowserWindow }, size) => {
          const nativeWindow = BrowserWindow.getAllWindows()[0];
          nativeWindow.setContentSize(size.width, size.height);
          const [width, height] = nativeWindow.getContentSize();
          return { width, height };
        }, size);
        await expect
          .poll(() => window.evaluate(() => ({ width: innerWidth, height: innerHeight })))
          .toEqual(contentSize);
      }
    });
    expect(
      await electronApp.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0]?.webContents.session.isPersistent(),
      ),
    ).toBe(false);
    expect(await window.evaluate(() => Object.isFrozen((globalThis as unknown as Window).promptStudioDesktop))).toBe(
      true,
    );
    expect(
      await window.evaluate(() => {
        const unsubscribe = (globalThis as unknown as Window).promptStudioDesktop.onStartupState(() => {});
        return unsubscribe();
      }),
    ).toBeUndefined();

    await expectNativeNotifications(electronApp, window, token);
    expect(await window.evaluate(() => (globalThis as unknown as Window).promptStudioDesktop.getProjectTabs())).toEqual(
      {
        projectIds: ["second", "first"],
      },
    );

    await test.step("opens a project in a separate native window and closes it independently", async () => {
      await window.getByRole("textbox", { name: "Draft" }).fill("Keep this draft");
      await window.evaluate(() =>
        (globalThis as unknown as Window).promptStudioDesktop.openWindow({ projectId: "first" }),
      );
      const additional = () =>
        electronApp
          .context()
          .pages()
          .find((page) => page !== window && page.url() === window.url());
      await expect.poll(additional).toBeDefined();
      const page = additional()!;
      const readProjectTabs = () => (globalThis as unknown as Window).promptStudioDesktop.getProjectTabs();
      expect(await page.evaluate(readProjectTabs)).toEqual({ projectIds: ["first"] });
      await page.evaluate(() =>
        (globalThis as unknown as Window).promptStudioDesktop.setProjectTabs({ projectIds: ["first", "third"] }),
      );
      expect(await window.evaluate(readProjectTabs)).toEqual({ projectIds: ["second", "first"] });
      await expectSharedPreferences(window, page);
      await electronApp.evaluate(({ BrowserWindow }) => {
        const newest = BrowserWindow.getAllWindows().sort((left, right) => right.id - left.id)[0];
        newest.close();
      });
      await expect
        .poll(() => electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length))
        .toBe(1);
      await expect(window.getByRole("textbox", { name: "Draft" })).toHaveValue("Keep this draft");
    });
    expect(
      await window.evaluate(() => Object.keys((globalThis as unknown as Window).promptStudioDesktop).sort()),
    ).toEqual(desktopPublicMethods);

    expect(await window.evaluate(() => (globalThis as unknown as Window).open("file:///blocked"))).toBeNull();
    expect(await electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1);
    expect(await window.evaluate(async () => (await navigator.permissions.query({ name: "geolocation" })).state)).toBe(
      "denied",
    );

    await electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.minimize());
    const secondInstance = spawn(electronPath, [appPath, `--user-data-dir=${join(home, "electron-user-data")}`], {
      env: launchEnvironment,
      stdio: "ignore",
    });
    const secondExitCode = await new Promise<number | null>((resolveExit) =>
      secondInstance.once("exit", (code) => resolveExit(code)),
    );
    expect(secondExitCode).toBe(0);
    expect(await electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.isMinimized())).toBe(
      false,
    );

    await finishTrace();
    const closed = electronApp.waitForEvent("close");
    await electronApp.evaluate(({ app }) => app.quit());
    await closed;
    expect(
      (
        await fetch(`${descriptor.origin}/runtime/ready`, {
          headers: { authorization: `Bearer ${token}` },
        })
      ).ok,
    ).toBe(true);
  } finally {
    dashboardResponse.resolve();
    await finishTrace();
    await electronApp.close().catch(() => {});
    for (const response of eventResponses) response.end();
    await new Promise<void>((resolveClose) => server.close(() => resolveClose()));
  }
});

test("keeps startup failures in an actionable recovery window", async () => {
  const home = createHome();
  const electronApp = await electron.launch({
    executablePath: electronPath,
    args: [appPath, `--user-data-dir=${join(home, "electron-user-data")}`],
    env: environment({ PSTDIO_HOME: home }),
  });
  const finishTrace = await startElectronTrace(electronApp.context(), "startup-recovery");
  try {
    const window = await waitForLifecyclePage(electronApp.context());
    await expect(window.getByRole("alert")).toBeVisible();
    expect(await electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.isVisible())).toBe(true);
    await expect(window.getByRole("button", { name: "Open logs" })).toBeVisible();
    await expect(window.getByRole("button", { name: "Export diagnostics" })).toBeVisible();
    await expect(window.getByRole("button", { name: "Copy logs", exact: true })).toHaveCount(0);
    await expect(window.getByRole("button", { name: "Quit" })).toBeVisible();
    expect(
      await electronApp.evaluate(
        ({ Menu }) => Menu.getApplicationMenu()!.getMenuItemById("workbench.settings.open")!.enabled,
      ),
    ).toBe(false);
  } finally {
    await finishTrace();
    await electronApp.evaluate(({ app }) => app.exit(0)).catch(() => {});
    await electronApp.close().catch(() => {});
  }
});
