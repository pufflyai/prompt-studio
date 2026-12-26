import { rmSync } from "node:fs";
import { defaultPageResourceCodec } from "@pstdio/sdk/extensions";
import { createPlannerTicket, getPlannerTicketStatuses, startPlannerWork } from "../helpers/planner-api";
import { nativePublicTextEditor } from "../helpers/verify-public-text-editor";
import { openViewActions, viewAction } from "../helpers/view-actions";
import { expect, test } from "../scripts/session-test";
import { uiOrigin as apiBase } from "../ui-server";
import { openTicketPageInMain } from "./helpers/open-ticket-in-main";
import {
  createResourceActionsProject as createProject,
  expectResourceMenuItems as expectMenuItems,
  prepareResourceActionsDashboard as prepareDashboard,
} from "./helpers/resource-actions";
import { leaveSidenavLevel, showSidenavEntry } from "./helpers/sidenav-navigation";
import { createGitRepo } from "./helpers/workspace-session-attempt";

test("shows the same ticket and workspace actions on rows and in open views", async ({ page, request }) => {
  test.slow();
  const repoRoot = createGitRepo("pstdio-resource-actions-", "resource actions e2e");
  let projectId: string | undefined;

  try {
    const project = await createProject(request, repoRoot, (created) => {
      projectId = created.id;
    });
    const statuses = await getPlannerTicketStatuses(request, apiBase, project.id);
    const statusId = (statuses.find((status) => status.isDefault) ?? statuses[0])?.id;
    const ticket = await createPlannerTicket(request, apiBase, project.id, {
      content: "Keep actions beside resources",
      statusId,
    });
    const attempt = await startPlannerWork(request, apiBase, project.id, {
      ticketId: ticket.id,
    });

    await prepareDashboard(page, project.id);
    await page.goto(`/projects/${project.id}/tickets`);

    const sidenav = page.locator('[data-workbench-region="sidenav"]');
    await sidenav.getByRole("option", { name: "Tickets", exact: true }).first().click();
    const ticketCard = page.locator('[data-testid="renderer-card"]:visible').filter({ hasText: ticket.title }).first();
    await expect(ticketCard).toBeVisible({ timeout: 30_000 });
    await openTicketPageInMain(page, request, project.id, ticket.id);
    await expect(
      sidenav.getByRole("option", {
        name: `${ticket.shorthand} ${ticket.title}`,
        exact: true,
      }),
    ).toBeVisible();
    await leaveSidenavLevel(page);
    const workspacesNavigation = await showSidenavEntry(page, "Workspaces");
    await workspacesNavigation.click();
    const ticketsNavigation = sidenav.getByRole("option", { name: "Tickets", exact: true }).first();
    await expect(ticketsNavigation).toBeVisible();
    await ticketsNavigation.click();
    await expect(ticketCard).toBeVisible();

    await ticketCard.click({ button: "right" });
    await expectMenuItems(page, ["Implement ticket", "Refine ticket", "Break into sub-tickets"]);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menuitem", { name: "Implement ticket", exact: true })).toBeHidden();
    await openTicketPageInMain(page, request, project.id, ticket.id);
    await expect(
      sidenav.getByRole("option", {
        name: `${ticket.shorthand} ${ticket.title}`,
        exact: true,
      }),
    ).toBeVisible();
    await leaveSidenavLevel(page);
    await workspacesNavigation.click();
    await expect(ticketsNavigation).toBeVisible();
    await ticketsNavigation.click();
    await expect(ticketCard).toBeVisible();

    const typeTag = ticketCard.getByRole("button", { name: "Type", exact: true });
    await typeTag.hover();
    await expect(page.getByRole("menuitemradio", { name: "Bug", exact: true })).toHaveCount(0);
    await typeTag.click();
    const bugMenuItem = page.getByRole("menuitemradio", {
      name: "Bug",
      exact: true,
    });
    await expect(bugMenuItem).toBeVisible();
    const updateResponse = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        new URL(response.url()).pathname.endsWith(
          "/extensions/commands/pstdio.planner.view.tickets.kanban.onAttributeChange/execute",
        ) &&
        response.status() === 200,
    );
    await bugMenuItem.click();
    await updateResponse;
    await expect(bugMenuItem).toBeHidden();
    await openTicketPageInMain(page, request, project.id, ticket.id);
    const selectedTicketRow = sidenav.getByRole("option", {
      name: `${ticket.shorthand} ${ticket.title}`,
      exact: true,
    });
    await expect(selectedTicketRow).toBeVisible();
    await expect(nativePublicTextEditor(page)).toContainText("Keep actions beside resources");
    await openViewActions(page);
    for (const name of ["Implement ticket", "Refine ticket", "Break into sub-tickets"])
      await expect(viewAction(page, name)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menuitem", { name: "Implement ticket", exact: true })).toBeHidden();

    await leaveSidenavLevel(page);
    await workspacesNavigation.click();
    const workspaceRow = page
      .getByRole("region", { name: "Main", exact: true })
      .getByRole("option")
      .filter({ hasText: attempt.workspace.workspace_shorthand })
      .first();
    await expect(workspaceRow).toBeVisible({ timeout: 30_000 });
    await workspaceRow.click({ button: "right" });
    await expectMenuItems(page, ["Open terminal", "Rename workspace", "Delete workspace"]);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menuitem", { name: "Open terminal", exact: true })).toBeHidden();

    await workspaceRow.click();
    // A workspace page keeps its Files and Changes tabs, so its open tab carries the workspace actions.
    const workspaceTab = page
      .locator('[data-workbench-tab-tray="main"]')
      .getByRole("tab", { name: "Files", exact: true });
    await expect(workspaceTab).toHaveAttribute("aria-selected", "true");
    await expect(page).toHaveURL(
      (url) => defaultPageResourceCodec.fromUri(url.searchParams.get("resource") ?? "")?.id === attempt.workspace.id,
    );
    await workspaceTab.click({ button: "right" });
    await expect(page.getByRole("menuitem", { name: "Open terminal", exact: true })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await openViewActions(page);
    for (const name of ["Open terminal", "Rename workspace", "Delete workspace"])
      await expect(viewAction(page, name)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menuitem", { name: "Open terminal", exact: true })).toBeHidden();
  } finally {
    await page.close();
    if (projectId) {
      const response = await request.delete(`${apiBase}/v1/projects/${projectId}`);
      expect(response.ok()).toBe(true);
    }
    rmSync(repoRoot, { recursive: true, force: true });
  }
});
