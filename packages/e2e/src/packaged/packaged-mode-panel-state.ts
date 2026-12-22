import { expect, type Locator, type Page } from "@playwright/test";

const tabAction = async (page: Page, tab: Locator, name: string) => {
  await tab.focus();
  await page.keyboard.press("Shift+F10");
  await page.getByRole("menuitem", { name, exact: true }).click();
  await expect(page.getByRole("menu")).toHaveCount(0);
};

export const verifyModePanelState = async (page: Page, terminal: Locator) => {
  const bottom = page.locator('[data-workbench-panel="secondary"]:visible');
  const modeRoundTrip = async () => {
    const previous = page.url();
    const destination = new URL(previous);
    destination.pathname = `/projects/${destination.pathname.split("/")[2]}/extensions/test.mode/mode`;
    destination.search = "";
    await page.evaluate((url) => {
      window.history.pushState(null, "", url);
      window.dispatchEvent(new PopStateEvent("popstate"));
    }, destination.href);
    await expect(page.getByRole("tab", { name: "Mode content", exact: true })).toBeVisible();
    await expect(bottom).toHaveCount(0);
    await expect(terminal).toBeHidden();
    const status = page.frameLocator('iframe[title="Mode status"]:visible');
    await expect(status.getByText("Mode context", { exact: true })).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(previous);
  };
  await tabAction(page, terminal, "Unpin tab");
  await modeRoundTrip();
  await expect(terminal).toBeVisible();
  await expect(terminal).toHaveCSS("font-style", "italic");
  await expect(terminal).toHaveAttribute("aria-selected", "true");
  await page.getByRole("button", { name: "Hide Bottom Panel", exact: true }).click();
  await modeRoundTrip();
  await expect(bottom).toHaveCount(0);
  await page.getByRole("button", { name: "Show Bottom Panel", exact: true }).click();
  await tabAction(page, terminal, "Pin tab");

  const header = page.locator('[data-workbench-panel-header="secondary"]');
  await header.getByRole("button", { name: "Add panel", exact: true }).click();
  await page.getByRole("menuitem", { name: "Open terminal", exact: true }).click();
  await expect(header.getByRole("tab")).toHaveCount(2);
  await expect(terminal).toHaveAttribute("aria-selected", "false");
  const temporary = header.getByRole("tab", { selected: true });
  await tabAction(page, temporary, "Unpin tab");
  await expect(header.getByRole("tab")).toHaveCount(2);
  const destination = new URL(page.url());
  destination.pathname = `/projects/${destination.pathname.split("/")[2]}/sessions`;
  destination.search = "";
  await page.evaluate((url) => {
    window.history.pushState(null, "", url);
    window.dispatchEvent(new PopStateEvent("popstate"));
  }, destination.href);
  await expect(header.getByRole("tab")).toHaveCount(1);
  await expect(terminal).toBeVisible();
  await page.goBack();
  await expect(header.getByRole("tab")).toHaveCount(1);
};

export const verifyExtensionModeSessionRestore = async (page: Page, projectId: string) => {
  const previous = page.url();
  await page.goto(new URL(`/projects/${projectId}/extensions/test.mode/mode`, previous).href);
  await expect(page.getByRole("tab", { name: "Mode content", exact: true })).toBeVisible();
  const controls = page.getByRole("group", { name: "Panel controls" });
  const showSide = controls.getByRole("button", { name: "Show Side Panel", exact: true });
  await expect(showSide.or(controls.getByRole("button", { name: "Hide Side Panel", exact: true }))).toBeVisible();
  if (await showSide.isVisible()) await showSide.click();
  const side = page.getByTestId("workbench-side-panel-attached");
  const add = side
    .locator('[data-workbench-panel-header="side"]')
    .getByRole("button", { name: "Add panel", exact: true });
  // Before the extension catalog arrives, + opens the sole built-in terminal directly.
  await expect(add).toHaveAttribute("aria-haspopup", "menu");
  await add.click();
  await page.getByRole("menuitem", { name: "New session", exact: true }).click();
  const composer = side.locator('[data-testid="content-editable"][contenteditable="true"]:visible');
  await expect(composer).toBeVisible();
  await composer.fill("Keep this extension mode draft after reload");
  const createdTab = side.getByRole("tab", { selected: true });
  await createdTab.focus();
  await page.keyboard.press("Shift+F10");
  const pin = page.getByRole("menuitem", { name: "Pin tab", exact: true });
  const unpin = page.getByRole("menuitem", { name: "Unpin tab", exact: true });
  await expect(pin.or(unpin)).toBeVisible();
  // Explicit provider creation can already pin the draft; preserve that retained tab.
  if (await pin.count()) await pin.click();
  else {
    await expect(unpin).toBeVisible();
    await page.keyboard.press("Escape");
  }
  await expect(createdTab).toHaveCSS("font-style", "normal");
  await page.reload();
  await expect(composer).toHaveText("Keep this extension mode draft after reload");
  const sessionTab = side.getByRole("tab", { selected: true });
  await sessionTab.click({ button: "right" });
  const menu = page.getByRole("menu");
  await expect(menu.getByRole("menuitem", { name: "Unpin tab", exact: true })).toBeVisible();
  await page.frameLocator('iframe[title="Mode status"]:visible').getByText("Mode context", { exact: true }).click();
  await expect(menu).toBeHidden();
  await page.goto(previous);
};
