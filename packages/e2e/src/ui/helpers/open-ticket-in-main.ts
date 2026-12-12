import { type APIRequestContext, expect, type Locator, type Page } from "@playwright/test";
import type { NavigationTargetPage, PageLocation } from "@pstdio/sdk/extensions";
import type { WorkbenchCore } from "pstdio-dashboard/testing";
import { executePlannerCommand } from "../../helpers/planner-api";
import { uiOrigin } from "../../ui-server";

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

export const openTicketPageInMain = async (
  page: Page,
  request: APIRequestContext,
  projectId: string,
  ticketId: string,
) => {
  const target = await executePlannerCommand<NavigationTargetPage>(
    request,
    uiOrigin,
    projectId,
    "resolve-ticket-opening",
    {},
    { resource: { type: "ticket", id: ticketId, extensionId: "pstdio.planner", projectId } },
  );
  await page.evaluate(async (canonicalOpening) => {
    const host = window as Window & { __pstdioDashboardWorkbench?: WorkbenchCore };
    const workbench = host.__pstdioDashboardWorkbench;
    if (!workbench) throw new Error("Dashboard workbench is not ready");
    const target = JSON.parse(canonicalOpening) as NavigationTargetPage;
    await workbench.navigation.openTarget({ ...target, region: "main" });
  }, JSON.stringify(target));
};
