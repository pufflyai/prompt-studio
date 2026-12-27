import { type APIRequestContext, expect, type Locator, type Page } from "@playwright/test";
import type { NavigationTargetPage, PageLocation } from "@pstdio/sdk/extensions";
import type { WorkbenchCore } from "pst-dashboard/testing";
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

/** Files, related tickets, workspaces and sessions are in the open ticket's Properties panel. */
export const openTicketPanel = async (page: Page) => {
  const main = page.locator('[data-workbench-panel="main"]');
  // A retained page keeps its own hidden panel.
  const panel = main.locator('[data-view-panel="ticket.properties"]').filter({ visible: true });
  const open = main.getByRole("button", { name: "Properties", exact: true }).filter({ visible: true });
  await expect(panel.or(open).first()).toBeVisible();
  if (!(await panel.isVisible())) await open.click();
  await expect(panel).toBeVisible();
  return panel;
};

/** The group's buttons appear on hover, once the ticket's links have loaded. */
export const clickTicketGroupAction = async (panel: Locator, group: string, name: string) => {
  await expect(panel.getByRole("button", { name, exact: true, includeHidden: true })).toHaveCount(1);
  await panel.getByText(group, { exact: true }).hover();
  await panel.getByRole("button", { name, exact: true }).click();
};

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
