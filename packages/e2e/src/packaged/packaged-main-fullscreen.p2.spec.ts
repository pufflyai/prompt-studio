import type { ChildProcess } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { folderProjectInput } from "../helpers/folder-project";
import { homePage } from "../helpers/home-loading";
import { waitForDefaultExtensions } from "../scripts/default-extensions-readiness";
import { type Browser, chromium, expect, test } from "../scripts/playwright-test";
import { packagedFixtureExtensions } from "./packaged-fixture-extensions";
import { signInBrowser, startPackagedServe, stopProcess } from "./packaged-serve-helpers";

test("packaged Main fullscreen exits with Escape and resets on reload", async () => {
  const root = mkdtempSync(join(tmpdir(), "packaged-main-fullscreen-"));
  let child: ChildProcess | null = null;
  let browser: Browser | null = null;
  try {
    const defaults = JSON.parse(await packagedFixtureExtensions(root, ["pstdio-home", "pstdio-terminal"], ["webview"]));
    defaults.defaultExtensions[0].force = true;
    const logPath = test.info().outputPath("runtime.jsonl");
    const started = await startPackagedServe(root, {
      PSTDIO_DEFAULT_EXTENSIONS: JSON.stringify(defaults),
      PSTDIO_LOG_PATH: logPath,
    });
    child = started.child;
    browser = await chromium.launch();
    const page = await browser.newPage();
    await signInBrowser(page, started.descriptor);
    const picker = page.getByRole("dialog", { name: "Projects", exact: true });
    await expect(picker.getByText("No projects yet", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Enter Main fullscreen", exact: true })).toBeHidden();
    await expect(page.locator('[data-workbench-region="status"]')).toBeHidden();
    for (const button of await page.locator('#root button:not([role="dialog"] button)').all()) {
      await expect(button).toBeHidden();
    }
    await picker.getByRole("button", { name: "Settings", exact: true }).click();
    await expect(page.getByRole("option", { name: "Appearance", exact: true })).toBeVisible();
    await page.getByRole("button", { name: /^Close/ }).click();
    await expect(picker).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(picker).toBeVisible();
    await picker.getByRole("button", { name: "Create project", exact: true }).click();
    await page.getByRole("button", { name: "Close Create project", exact: true }).click();
    await expect(picker).toBeVisible();
    await page.screenshot({ path: test.info().outputPath("empty-project-selection.png") });

    const installedRoot = join(started.home, "extensions", "webview-host");
    await waitForDefaultExtensions(child, logPath);
    const installedNote = join(installedRoot, "local-note.txt");
    writeFileSync(installedNote, "Keep the installed source");
    await picker.getByRole("button", { name: "Create project", exact: true }).click();
    const path = page.getByRole("textbox", { name: "Folder path", exact: true });
    await path.fill(folderProjectInput({}).initial_workspace.params.path);
    await path.press("Enter");
    const created = page.waitForResponse(
      (response) => response.request().method() === "POST" && new URL(response.url()).pathname === "/v1/projects",
    );
    await page.getByRole("button", { name: "Open folder", exact: true }).click();
    const response = await created;
    expect(response.status()).toBe(201);
    expect(readFileSync(installedNote, "utf8")).toBe("Keep the installed source");
    const project = (await response.json()) as { id: string };
    await expect(page.getByRole("option", { name: "Home", exact: true })).toBeVisible();
    await expect(homePage(page)).toBeVisible();
    const attachedSide = page.getByTestId("workbench-side-panel-attached");
    await expect(attachedSide).toBeVisible();
    await page.getByRole("button", { name: "Hide Side Panel", exact: true }).click();
    await expect(attachedSide).toBeHidden();
    await page.getByRole("button", { name: "Show Side Panel", exact: true }).click();
    await expect(attachedSide).toBeVisible();
    const enter = page.getByRole("button", { name: "Enter Main fullscreen", exact: true });
    await enter.click();
    await expect(page.getByRole("button", { name: "Exit Main fullscreen", exact: true })).toBeVisible();
    // An open Side Panel floats over Main fullscreen; Escape closes it before leaving fullscreen.
    const fullscreenSide = page.getByRole("dialog", { name: "Side Panel", exact: true });
    await expect(fullscreenSide).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(fullscreenSide, "First Escape closes the floating Side Panel in Main fullscreen").toBeHidden();
    await expect(page.getByRole("button", { name: "Exit Main fullscreen", exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(enter, "Second Escape after closing Side restores focus to Enter Main fullscreen").toBeFocused();
    await expect(attachedSide).toBeVisible();
    await enter.click();
    await expect(fullscreenSide).toBeVisible();
    await page.getByRole("button", { name: "Close Side Panel", exact: true }).click();
    await expect(fullscreenSide).toBeHidden();
    // The Side panel shortcut reopens the floating panel without leaving fullscreen.
    await page.keyboard.press("Alt+Shift+E");
    await expect(fullscreenSide).toBeVisible();
    await page.keyboard.press("Alt+Shift+E");
    await expect(fullscreenSide).toBeHidden();
    await homePage(page).click();
    await page.keyboard.press("Escape");
    await expect(enter).toBeFocused();
    // Fullscreen keyboard checks below expect a closed Side Panel, so Escape leaves fullscreen.
    await page.getByRole("button", { name: "Hide Side Panel", exact: true }).click();
    await expect(attachedSide).toBeHidden();
    await enter.click();
    await page.reload();
    await expect(enter).toBeVisible();
    await page.goto(`${started.baseUrl}/projects/${project.id}/extensions/test.webview-host/host`);
    const guest = page.frameLocator('iframe[title="Host page"]');
    await expect(guest.getByRole("heading", { name: "Host contract", exact: true })).toBeVisible();
    await page.locator('iframe[title="Host page"]').focus();
    await guest.locator("body").dispatchEvent("keydown", {
      key: "\u00a0",
      code: "Space",
      altKey: true,
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    await expect(page.getByRole("region", { name: "Keyboard shortcut mode", exact: true })).toBeVisible();
    await page.keyboard.press("V");
    await expect(page.getByRole("region", { name: "Keyboard shortcut mode", exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("region", { name: "Keyboard shortcut mode", exact: true })).toBeHidden();
    await expect(page.locator('iframe[title="Host page"]')).toBeFocused();
    for (const [key, symbol, label] of [
      ["S", "Í", /Sidenav/],
      ["B", "ı", /Bottom Panel/],
      ["E", "Dead", /Side Panel/],
    ] as const) {
      const toggle = page
        .getByRole("group", { name: "Panel controls", exact: true })
        .getByRole("button", { name: label });
      const wasOpen = await toggle.getAttribute("aria-pressed");
      await guest.locator("body").dispatchEvent("keydown", {
        key: symbol,
        code: `Key${key}`,
        altKey: true,
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      });
      await expect(toggle).toHaveAttribute("aria-pressed", String(wasOpen !== "true"));
      await guest.locator("body").press(`Alt+Shift+${key}`);
      await expect(toggle).toHaveAttribute("aria-pressed", wasOpen!);
    }
    await guest.locator("body").press("Alt+Shift+Z");
    await expect(page.getByRole("button", { name: "Exit Main fullscreen", exact: true })).toBeVisible();
    await guest.locator("body").dispatchEvent("keydown", {
      key: "¸",
      code: "KeyZ",
      altKey: true,
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    await expect(enter).toBeVisible();
    await page.keyboard.press("Alt+Shift+Space");
    await expect(page.getByRole("region", { name: "Keyboard shortcut mode", exact: true })).toBeVisible();
    await page.keyboard.press("Alt+Shift+Z");
    await expect(page.getByRole("region", { name: "Keyboard shortcut mode", exact: true })).toBeHidden();
    await guest.locator("body").press("Escape");
    await expect(enter).toBeVisible();
  } finally {
    await browser?.close();
    if (child) await stopProcess(child);
    rmSync(root, { recursive: true, force: true });
  }
});
