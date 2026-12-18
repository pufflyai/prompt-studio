import type { ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { e2eExtensions } from "../default-extensions";
import { homePage } from "../helpers/home-loading";
import { type Browser, chromium, expect, test } from "../scripts/playwright-test";
import { PROVISIONED_CHROMIUM } from "./packaged-chromium";
import { signInBrowser, startPackagedServe, stopProcess } from "./packaged-serve-helpers";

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
      await page.getByRole("button", { name: "Create project", exact: true }).click();
      const path = page.getByRole("textbox", { name: "Folder path" });
      await path.fill(folder);
      await path.press("Enter");
      const created = page.waitForResponse(
        (response) => response.request().method() === "POST" && new URL(response.url()).pathname === "/v1/projects",
      );
      await page.getByRole("button", { name: "Open folder", exact: true }).click();
      expect((await created).ok()).toBe(true);
      const setup = page.getByRole("dialog", { name: "Setup", exact: true });
      const view = setup.frameLocator("iframe");
      const codex = view.getByRole("checkbox", { name: "Codex" });
      await expect(codex).toBeAttached();
      if (detected) {
        await expect(codex).toBeChecked();
        await view.getByText("Codex", { exact: true }).click();
      }
      await expect(view.getByRole("alert")).toBeVisible();
      await view.getByRole("button", { name: "Continue" }).click();
      const finish = view.getByRole("button", { name: "Finish" });
      await expect(finish).toBeVisible();
      await page.reload();
      await expect(finish).toBeVisible();
      await page.getByRole("button", { name: "Close Setup" }).click();
      await expect(homePage(page)).toBeVisible();
      if (detected) {
        await page.getByRole("option", { name: "Extensions", exact: true }).click();
        await page.getByTestId("extension-entry").filter({ hasText: "Onboarding" }).first().click();
        await page.getByTestId("extension-detail").getByRole("button", { name: "Configure" }).click();
        await page.getByRole("button", { name: "Open project setup" }).click();
      } else {
        await page.keyboard.press("Alt+Shift+K");
        const palette = page.getByRole("dialog", { name: "Command palette" });
        await palette.getByRole("textbox").fill(">Open project setup");
        await palette.getByRole("option", { name: /Open project setup/ }).click();
      }
      await expect(finish).toBeVisible();
      await view.getByText("Coding", { exact: true }).click();
      await finish.click();
      await expect(setup).toBeHidden();
      const status = page.waitForResponse((response) =>
        response.url().includes("pstdio.onboarding.command.status/execute"),
      );
      await page.reload();
      expect((await status).ok()).toBe(true);
      await expect(setup).toBeHidden();
    } finally {
      await browser?.close();
      if (child) await stopProcess(child);
      rmSync(root, { recursive: true, force: true });
    }
  });
}
