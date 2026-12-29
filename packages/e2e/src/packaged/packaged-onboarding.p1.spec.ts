import type { ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { e2eExtensions } from "../default-extensions";
import { homePage } from "../helpers/home-loading";
import { type Browser, chromium, expect, type Page, test } from "../scripts/playwright-test";
import { PROVISIONED_CHROMIUM } from "./packaged-chromium";
import { signInBrowser, startPackagedServe, stopProcess } from "./packaged-serve-helpers";

const createProject = async (page: Page, folder: string) => {
  await page.getByRole("button", { name: "Create project", exact: true }).click();
  const path = page.getByRole("textbox", { name: "Folder path" });
  await path.fill(folder);
  await path.press("Enter");
  const created = page.waitForResponse(
    (response) => response.request().method() === "POST" && new URL(response.url()).pathname === "/v1/projects",
  );
  await page.getByRole("button", { name: "Open folder", exact: true }).click();
  expect((await created).ok()).toBe(true);
};

const verifyClosed = async (page: Page, expected: "skipped" | "completed") => {
  // The host clears its pending intent only after processing the status and deciding against replay.
  const pending = () =>
    page.evaluate(() => Object.keys(localStorage).some((key) => key.startsWith("dashboard:setup:")));
  expect(await pending()).toBe(true);
  const status = page.waitForResponse((response) =>
    response.url().includes("pstdio.onboarding.command.project-setup-status/execute"),
  );
  await page.reload();
  expect(await (await status).json()).toMatchObject({ outcome: { ok: true, value: expected } });
  await expect.poll(pending).toBe(false);
  await expect(page.getByRole("dialog", { name: "Setup", exact: true })).toBeHidden();
};

for (const detected of [false, true]) {
  test(`fresh setup remains reachable after dismissal (CLI detected: ${detected})`, async () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "packaged-onboarding-")));
    let child: ChildProcess | undefined;
    let browser: Browser | undefined;
    try {
      const folder = join(root, "project");
      mkdirSync(folder);
      // Shadow developer tools so version probes never run a real agent.
      const bin = join(root, "bin");
      mkdirSync(bin);
      for (const name of ["codex", "claude", "opencode", "pi"]) {
        const windows = process.platform === "win32";
        const output = detected && name === "codex" ? "1.2.3" : "unavailable";
        writeFileSync(
          join(bin, windows ? `${name}.cmd` : name),
          `${windows ? "@echo off\r\n" : "#!/bin/sh\n"}echo ${output}\n`,
          { mode: 0o755 },
        );
      }
      const runtime = await startPackagedServe(root, {
        PATH: bin + delimiter + process.env.PATH,
        PSTDIO_DEFAULT_EXTENSIONS: e2eExtensions("pstdio-home", "pstdio-onboarding", "pstdio-base-themes"),
      });
      child = runtime.child;
      browser = await chromium.launch(PROVISIONED_CHROMIUM);
      const page = await browser.newPage();
      await signInBrowser(page, runtime.descriptor);
      await createProject(page, folder);
      const setup = page.getByRole("dialog", { name: "Setup", exact: true });
      const view = setup.frameLocator("iframe");
      const codex = view.getByRole("checkbox", { name: "Codex" });
      // Setup loads its choices after project creation and may still be detecting installed CLIs.
      const expectSetup = expect.configure({ timeout: 15_000 });
      await expectSetup(setup).toBeVisible();
      await expectSetup(codex).toBeAttached();
      if (detected) {
        await expectSetup(codex).toBeChecked();
        await view.getByText("Codex", { exact: true }).click();
      }
      await expectSetup(view.getByRole("alert")).toBeVisible();
      await view.getByRole("button", { name: "Continue" }).click();
      const finish = view.getByRole("button", { name: "Finish" });
      await expectSetup(finish).toBeVisible();
      await page.reload();
      await expectSetup(finish).toBeVisible();
      await page.getByRole("button", { name: "Close Setup" }).click();
      await expect(homePage(page)).toBeVisible();
      if (detected) {
        await page.getByRole("option", { name: "Extensions", exact: true }).click();
        await page.getByTestId("extension-entry").filter({ hasText: "Onboarding" }).first().click();
        await page.getByTestId("extension-detail").getByTestId("extension-manage").click();
        await page.getByRole("menuitem", { name: "Configure", exact: true }).click();
        await page.getByRole("button", { name: "Open project setup" }).click();
      } else {
        await page.keyboard.press("Alt+Shift+K");
        const palette = page.getByRole("dialog", { name: "Command palette" });
        await palette.getByRole("textbox").fill(">Open project setup");
        await palette.getByRole("option", { name: /Open project setup/ }).click();
      }
      await expectSetup(finish).toBeVisible();
      await view.getByText("Coding", { exact: true }).click();
      await finish.click();
      await expect(setup).toBeHidden();
      await verifyClosed(page, "completed");
    } finally {
      await browser?.close();
      if (child) await stopProcess(child);
      rmSync(root, { recursive: true, force: true });
    }
  });
}

test("Skip during loading survives reload and a missing setup provider offers repair", async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "packaged-onboarding-skip-")));
  const release = Promise.withResolvers<void>();
  let child: ChildProcess | undefined;
  let browser: Browser | undefined;
  try {
    const folder = join(root, "project");
    mkdirSync(folder);
    const runtime = await startPackagedServe(root, {
      PSTDIO_DEFAULT_EXTENSIONS: e2eExtensions("pstdio-home", "pstdio-onboarding"),
    });
    child = runtime.child;
    browser = await chromium.launch(PROVISIONED_CHROMIUM);
    const page = await browser.newPage();
    await signInBrowser(page, runtime.descriptor);
    const read = page.waitForRequest("**/pstdio.onboarding.command.read/execute");
    await page.route("**/pstdio.onboarding.command.read/execute", async (route) => {
      await release.promise;
      await route.abort();
    });
    await createProject(page, folder);
    await read;
    const setup = page.getByRole("dialog", { name: "Setup", exact: true });
    await setup.frameLocator("iframe").getByRole("button", { name: "Skip setup" }).click();
    await expect(setup).toBeHidden();
    release.resolve();
    await verifyClosed(page, "skipped");
    // Exercise the host with the catalog returned when an enabled provider fails to import.
    await page.route("**/extensions/ui", async (route) => {
      const response = await route.fetch();
      const catalog = await response.json();
      await route.fulfill({
        response,
        json: {
          ...catalog,
          projectSetups: [],
          diagnostics: [
            {
              code: "extension_import_failed",
              extensionId: "pstdio.onboarding",
              severity: "error",
              message: "Import failed",
            },
          ],
        },
      });
    });
    await page.reload();
    await page.getByText("Project setup couldn’t load", { exact: true }).click({ timeout: 10000 });
    await page.getByRole("button", { name: "Open Extensions", exact: true }).click();
    await expect(page.getByTestId("extensions-panel")).toBeVisible();
  } finally {
    release.resolve();
    await browser?.close();
    if (child) await stopProcess(child);
    rmSync(root, { recursive: true, force: true });
  }
});
