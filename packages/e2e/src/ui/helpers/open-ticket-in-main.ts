import type { Locator, Page } from "@playwright/test";

export const openTicketInMain = async (page: Page, card: Locator) => {
  await card.click();
  const side = page.locator('[data-workbench-panel="side"]');
  await side.getByRole("tab", { selected: true }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Move to Main", exact: true }).click();
};
