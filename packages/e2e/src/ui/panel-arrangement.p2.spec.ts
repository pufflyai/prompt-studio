import { expect, test } from "@playwright/test";
import { folderProjectInput } from "../helpers/folder-project";
import { homePage } from "../helpers/home-loading";
import { uiOrigin as apiBase } from "../ui-server";

test("an invalid drop onto Home preserves the terminal's live view and shell state", async ({ page, request }) => {
  const response = await request.post(`${apiBase}/v1/projects`, {
    data: folderProjectInput({ name: "Arrange a live terminal" }),
  });
  expect(response.ok()).toBe(true);
  const project = await response.json();
  await page.addInitScript((id: string) => {
    localStorage.setItem("onboarding-complete", "true");
    localStorage.setItem("dashboard-wb2:selected-project:global", id);
  }, project.id);
  await page.goto(`/projects/${project.id}/`);
  await expect(homePage(page)).toBeVisible();
  const originalUrl = page.url();
  const main = page.getByRole("region", { name: "Main", exact: true });
  // Home is tabless even while other panels contain tabs.
  const mainTray = page.locator('[data-workbench-tab-tray="main"]');
  await expect(mainTray).toHaveCount(0);
  await page.getByRole("button", { name: "Show Side Panel", exact: true }).click();
  const side = page.locator('[data-workbench-panel-header="side"]');
  await side.getByRole("button", { name: "Add panel", exact: true }).click();
  await page.getByRole("menuitem", { name: "Open terminal", exact: true }).click();
  const terminal = page.locator(".xterm:visible");
  await expect(terminal).toHaveCount(1);
  // Projects have no Bottom panel, so Main ends level with Side.
  const bottom = async (panel: string) => {
    const box = (await page.locator(`[data-workbench-panel="${panel}"]:visible`).boundingBox())!;
    return box.y + box.height;
  };
  await expect.poll(async () => (await bottom("main")) - (await bottom("side"))).toBe(0);
  await terminal.evaluate((element) => {
    (window as Window & { retainedTerminal?: Element }).retainedTerminal = element;
  });
  await terminal.click();
  const input = page.getByRole("textbox", { name: "Terminal input" });
  await input.pressSequentially("export ARRANGEMENT_STATE=kept");
  await input.press("Enter");
  const tab = side.getByRole("tab");
  const instanceId = await tab.locator("..").getAttribute("data-workbench-tab");
  const start = (await tab.boundingBox())!;
  const target = (await main.boundingBox())!;
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(start.x + start.width / 2 + 10, start.y + start.height / 2, { steps: 3 });
  // Home owns page content, so a terminal dropped in its center stays in Side.
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 12 });
  await expect(page.locator('[data-workbench-tab-drop="main"][data-drop-active]')).toHaveCount(0);
  await page.mouse.up();
  const retained = side.locator(`[data-workbench-tab="${instanceId}"]`).getByRole("tab");
  await expect(retained).toHaveAttribute("aria-selected", "true");
  await expect(mainTray).toHaveCount(0);
  expect(
    await terminal.evaluate(
      (element) => element === (window as Window & { retainedTerminal?: Element }).retainedTerminal,
    ),
  ).toBe(true);
  await terminal.click();
  await input.pressSequentially('printf "__arrangement_%s__\\n" "$ARRANGEMENT_STATE"');
  await input.press("Enter");
  await expect(terminal.locator(".xterm-rows")).toContainText("__arrangement_kept__");
  expect(page.url()).toBe(originalUrl);
  await expect(side.getByRole("tab")).toHaveCount(1);
  await retained.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Reset layout", exact: true }).click();
  await expect(mainTray).toHaveCount(0);
  await expect(homePage(page)).toBeVisible();
});
