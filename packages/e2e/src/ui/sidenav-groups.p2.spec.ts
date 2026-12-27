import { expect, test } from "@playwright/test";
import { folderProjectInput } from "../helpers/folder-project";
import { createPlannerTicket } from "../helpers/planner-api";
import { createTreeGroup, verifyTreeGroups } from "../helpers/tree-groups";
import { uiOrigin } from "../ui-server";
import { openTicketInMain } from "./helpers/open-ticket-in-main";
import { showSidenavEntry } from "./helpers/sidenav-navigation";

test.beforeEach(async ({ page, request }) => {
  const response = await request.post(`${uiOrigin}/v1/projects`, {
    data: folderProjectInput({ name: "Sidenav groups" }),
  });
  expect(response.ok()).toBe(true);
  const project = await response.json();
  await page.addInitScript((projectId: string) => {
    localStorage.setItem("onboarding-complete", "true");
    localStorage.setItem("dashboard-wb2:selected-project:global", projectId);
  }, project.id);
  await page.goto(`/projects/${project.id}/extensions/pstdio.pstdio-workspaces/workspaces`);
});

test("creates and persists Sidenav groups and returns their rows when removed", async ({ page }) => {
  const sidenav = page.locator('[data-workbench-region="sidenav"]');
  const search = sidenav.getByRole("option", { name: "Search", exact: true });
  await expect(search).toBeVisible();
  await verifyTreeGroups(page, sidenav, search);
});

test("keeps custom groups in place while a ticket is open", async ({ page, request }) => {
  const projectId = new URL(page.url()).pathname.split("/")[2]!;
  const ticket = await createPlannerTicket(request, uiOrigin, projectId, { content: "Navigation group ticket" });
  const openTicket = async () => {
    await (await showSidenavEntry(page, "Tickets")).click();
    await openTicketInMain(page, page.getByTestId("renderer-card").filter({ hasText: ticket.title }));
  };
  const sidenav = page.locator('[data-workbench-region="sidenav"]');
  const search = sidenav.getByRole("option", { name: "Search", exact: true });
  const rootGroup = await createTreeGroup(page, sidenav, "Project shortcuts");

  await openTicket();
  await expect(page).toHaveURL(/\/ticket\?resource=/);
  await expect(search).toBeVisible();
  await expect(rootGroup).toBeVisible();
});
