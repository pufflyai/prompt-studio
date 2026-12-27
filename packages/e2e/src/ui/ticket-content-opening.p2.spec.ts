import { expect, test } from "@playwright/test";
import { folderProjectInput } from "../helpers/folder-project";
import { createPlannerTicket, executePlannerCommand } from "../helpers/planner-api";
import { uiOrigin } from "../ui-server";
import { openSelectedTicketInMain, openTicketPanel } from "./helpers/open-ticket-in-main";

// Prepare a project, create its review request and load the two cold content surfaces.
test.setTimeout(120_000);

test("ticket content opens with pending requests while navigation details are still loading", async ({
  page,
  request,
}) => {
  // Critical risk: review requests or a slow sidebar must not prevent reading the ticket.
  const created = await request.post(`${uiOrigin}/v1/projects`, {
    data: folderProjectInput({ name: "Immediate ticket content" }),
  });
  expect(created.ok()).toBe(true);
  const { id } = await created.json();
  const sidebar = Promise.withResolvers<void>();
  let sidebarRequested = false;
  try {
    const ticket = await createPlannerTicket(request, uiOrigin, id, {
      content: "# Read this ticket\n\nThe description is available before navigation details.",
    });
    await executePlannerCommand(request, uiOrigin, id, "request-review", {
      ticket: ticket.id,
      title: "Confirm the change",
      instructions: "Check the proposed behavior.",
      request: { kind: "task" },
    });
    await page.addInitScript(() => {
      if (window.top === window) localStorage.setItem("onboarding-complete", "true");
    });
    await page.goto(`/projects/${id}/`);
    await page.getByRole("option", { name: "Tickets", exact: true }).click();
    const boardPath = `/projects/${id}/extensions/pstdio.planner/tickets`;
    await expect(page).toHaveURL(boardPath);
    const card = page.getByTestId("renderer-card").filter({ hasText: ticket.title }).first();
    await expect(card).toBeVisible();
    await page.route(/ticket-links.*\/execute/, async (route) => {
      sidebarRequested = true;
      await sidebar.promise;
      await route.continue();
    });
    await card.getByText(ticket.title, { exact: true }).click();
    const side = page.locator('[data-workbench-panel="side"]');
    const ticketTab = side.getByRole("tab", { name: /Read this ticket/ });
    await expect(ticketTab).toBeVisible();
    await expect(page).toHaveURL(boardPath);
    const body = page.getByTestId("content-editable").filter({ visible: true }).first();
    await expect(body).toContainText("The description is available before navigation details.");
    await openSelectedTicketInMain(page);
    await expect(page).toHaveURL(/\/ticket\?resource=/);
    await openTicketPanel(page);
    await expect.poll(() => sidebarRequested).toBe(true);
    await expect(body).toContainText("The description is available before navigation details.");
    sidebar.resolve();
    await page.unrouteAll({ behavior: "wait" });
    await page.getByRole("option", { name: /Needs attention/ }).click();
    await expect(page).toHaveURL(/\/ticket-requests\?resource=/);
    await expect(
      page
        .getByRole("region", { name: "Main", exact: true })
        .frameLocator('iframe[title="Needs attention"]')
        .getByText("Confirm the change", { exact: true }),
    ).toBeVisible({ timeout: 15_000 });
  } finally {
    sidebar.resolve();
    await page.unrouteAll({ behavior: "wait" });
    await request.delete(`${uiOrigin}/v1/projects/${id}`);
  }
});
