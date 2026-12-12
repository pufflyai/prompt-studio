import { expect, type Locator, type Page } from "@playwright/test";
import type { NavigationTargetPage, PageLocation } from "@pstdio/sdk/extensions";
import type { WorkbenchCore } from "pstdio-dashboard/testing";

export const openSelectedTicketInMain = (page: Page) =>
  page.evaluate(async () => {
    const host = window as Window & { __pstdioDashboardWorkbench?: WorkbenchCore };
    const workbench = host.__pstdioDashboardWorkbench;
    const viewer = workbench?.layout.getActivePanel("side");
    if (!workbench || viewer?.resource?.type !== "ticket" || !viewer.pageContext)
      throw new Error("No ticket selected in Side");
    const toTarget = (location: PageLocation): NavigationTargetPage => ({
      ...location,
      kind: "page",
      parent: location.parent && toTarget(location.parent),
    });
    const target = toTarget({ ...viewer.pageContext, resource: viewer.resource });
    await workbench.navigation.openTarget({ ...target, region: "main" });
  });

export const openTicketInMain = async (page: Page, card: Locator) => {
  await card.click();
  const side = page.locator('[data-workbench-panel="side"]');
  await expect(side.getByRole("tab", { selected: true })).toBeVisible();
  await openSelectedTicketInMain(page);
};
