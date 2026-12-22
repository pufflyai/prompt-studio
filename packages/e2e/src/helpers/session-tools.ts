import { expect, type Page } from "@playwright/test";
import { isSessionChatAction } from "./session-chat-actions";

export const verifySessionTools = async (page: Page) => {
  const main = page.locator('[data-workbench-panel="main"]');
  const editor = main.getByTestId("content-editable").filter({ visible: true });
  await expect(editor).toBeVisible();
  const breadcrumb = page.getByRole("navigation", { name: "breadcrumb" });
  await expect(breadcrumb).toContainText("Sessions");
  const sessionIcons = breadcrumb.locator("svg.lucide-message-circle");
  await expect(sessionIcons).toHaveCount(2);
  await expect(sessionIcons.nth(0)).toBeVisible();
  await expect(sessionIcons.nth(1)).toBeVisible();
  await expect(page.getByRole("navigation", { name: "breadcrumb" })).toContainText("New session");
  await expect(main.getByRole("tab")).toHaveCount(0);
  await expect(main.getByRole("button", { name: "Add panel", exact: true })).toHaveCount(0);
  const created = page.waitForResponse((response) => isSessionChatAction(response.request(), "submit"));
  await editor.fill("Main session");
  await main.getByTestId("send-message-button").filter({ visible: true }).click();
  const response = await created;
  expect(response.ok()).toBe(true);
  const outcome = (await response.json()).outcome;
  expect(outcome.ok).toBe(true);
  const session = outcome.navigationRequests[0].resource as { id: string };
  await expect(page).toHaveURL(
    (url) => url.pathname.endsWith("/conversation") && Boolean(url.searchParams.get("resource")?.includes(session.id)),
  );
  await expect(main.getByRole("tab")).toHaveCount(0);
  const mainUrl = page.url();
  await page.locator("[data-workbench-breadcrumb-resource-actions]").click();
  await page.getByRole("menuitem", { name: "New session", exact: true }).click();
  await expect(page).toHaveURL(/\/conversations\/new\?/);
  await expect(breadcrumb).toContainText("New session");
  await page.goBack();
  await expect(page).toHaveURL(mainUrl);

  const showSide = page.getByRole("button", { name: "Show Side Panel", exact: true });
  if (await showSide.isVisible()) await showSide.click();
  const side = page.locator('[data-workbench-panel="side"]');
  await side.getByRole("button", { name: "Add panel", exact: true }).click();
  await page.getByRole("menuitem", { name: "New session", exact: true }).click();
  const draft = side.getByRole("tab", { name: "New session", exact: true });
  await expect(draft).toBeVisible();
  const sideCreated = page.waitForResponse((response) => isSessionChatAction(response.request(), "submit"));
  await side.getByTestId("content-editable").filter({ visible: true }).fill("Side session");
  await side.getByTestId("send-message-button").filter({ visible: true }).click();
  const sideResponse = await sideCreated;
  expect(sideResponse.ok()).toBe(true);
  expect((await sideResponse.json()).outcome.ok).toBe(true);
  const sideSession = side.getByRole("tab", { name: /Side session/ });
  await expect(sideSession).toBeVisible();
  await expect(page).toHaveURL(mainUrl);
  const tabIds = () =>
    side
      .locator("[data-workbench-tab]")
      .evaluateAll((tabs) => tabs.map((tab) => tab.getAttribute("data-workbench-tab")));
  const beforeTerminal = await tabIds();
  await side.getByRole("button", { name: "Add panel", exact: true }).click();
  await page.getByRole("menuitem", { name: "Open terminal", exact: true }).click();
  await expect(side.locator("[data-workbench-tab]")).toHaveCount(beforeTerminal.length + 1);
  const terminalId = (await tabIds()).find((id) => !beforeTerminal.includes(id));
  expect(terminalId).toBeTruthy();
  const terminal = side.locator(`[data-workbench-tab="${terminalId}"]`).getByRole("tab");
  await expect(terminal).toBeVisible();
  const ids = await side
    .locator("[data-workbench-tab]")
    .evaluateAll((tabs) => tabs.map((tab) => tab.getAttribute("data-workbench-tab")));
  const sidenav = page.locator('[data-workbench-region="sidenav"]');
  await sidenav.getByRole("option", { name: "Home", exact: true }).click();
  await expect(page).toHaveURL(/\/extensions\/pstdio\.home\/home$/);
  const homeUrl = page.url();
  await sidenav.getByRole("option", { name: "Sessions", exact: true }).click();
  await expect(side.getByRole("tab", { name: "Sessions", exact: true })).toBeVisible();
  await expect(page).toHaveURL(homeUrl);
  await side.getByRole("listbox").getByText("Sessions", { exact: true }).hover();
  await side.getByRole("button", { name: "New session", exact: true }).click();
  await expect(page).toHaveURL(/\/conversations\/new\?/);
  await expect(breadcrumb).toContainText("New session");
  const mainBeforeClose = page.url();
  await page.getByRole("button", { name: "Close Sessions", exact: true }).click();
  await expect(side.getByRole("tab")).toHaveCount(2);
  await expect(page).toHaveURL(mainBeforeClose);
  await expect(breadcrumb).toContainText("New session");
  await expect(editor).toBeVisible();
  await terminal.click();
  await expect(terminal).toHaveAttribute("aria-selected", "true");
  await page.reload();
  await expect(sideSession).toBeVisible();
  await expect(terminal).toBeVisible();
  // The restored terminal focuses its input after its engine loads. Wait before opening its menu.
  await expect(side.getByRole("textbox", { name: "Terminal input" })).toBeVisible();
  expect(
    await side
      .locator("[data-workbench-tab]")
      .evaluateAll((tabs) => tabs.map((tab) => tab.getAttribute("data-workbench-tab"))),
  ).toEqual(ids);
  for (const tab of [terminal, sideSession]) {
    await tab.click({ button: "right" });
    await page.getByRole("menuitem", { name: "Close tab", exact: true }).click();
    await expect(tab).toHaveCount(0);
  }
  if (await showSide.isVisible()) await showSide.click();
  await expect(side.getByRole("group", { name: "Available tabs" })).toBeVisible();
  await side.getByRole("button", { name: "Add panel", exact: true }).click();
  await page.getByRole("menuitem", { name: "New session", exact: true }).click();
  await expect(draft).toBeVisible();
  await expect(side.getByTestId("content-editable").filter({ visible: true })).toBeVisible();
};
