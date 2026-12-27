import { folderProjectInput } from "../helpers/folder-project";
import { createPlannerTicket, executePlannerCommand, getPlannerTicketStatuses } from "../helpers/planner-api";
import { type APIRequestContext, expect, type Page, test } from "../scripts/session-test";
import { uiOrigin as apiBase } from "../ui-server";
import { openTicketInMain, openTicketPanel } from "./helpers/open-ticket-in-main";

const deleteAllProjects = async (request: APIRequestContext) => {
  const res = await request.get(`${apiBase}/v1/projects/query`);
  const projects = (await res.json()).items as { id: string }[];
  for (const project of projects) await request.delete(`${apiBase}/v1/projects/${project.id}`);
};

const createProjectViaApi = async (request: APIRequestContext, name: string, folderPath?: string) => {
  const res = await request.post(`${apiBase}/v1/projects`, { data: folderProjectInput({ name }, folderPath) });
  expect(res.ok()).toBe(true);
  return (await res.json()) as { id: string };
};

// Mirrors tickets.spec.ts: enough local state to land directly on the tickets board.
const bypassOnboarding = async (page: Page, projectId: string) => {
  await page.addInitScript((currentProjectId: string) => {
    localStorage.setItem("onboarding-complete", "true");
    localStorage.setItem("selected-agent", "pstdio.harness-open-code.harness.opencode");
    localStorage.setItem("dashboard-wb2:selected-project:global", currentProjectId);
    localStorage.setItem(
      `pstdio-project-settings/projects/${currentProjectId}/values`,
      JSON.stringify({
        state: {
          lastSelectedAgent: "pstdio.harness-open-code.harness.opencode",
          lastSelectedModels: [],
          lastSelectedRepo: "",
          lastSelectedBranches: [],
          sessionModalState: "closed",
          selectedSessionId: null,
        },
        version: 0,
      }),
    );
  }, projectId);
};

test.describe("Ticket sidenav sessions", () => {
  let projectId: string;

  test.beforeEach(async ({ request }) => {
    await deleteAllProjects(request);
    const project = await createProjectViaApi(request, "Ticket Sidenav Sessions Project");
    projectId = project.id;
  });

  test("lists a Refine ticket session in the open ticket's Sessions group", async ({ page, request }) => {
    const statuses = await getPlannerTicketStatuses(request, apiBase, projectId);
    const ticket = await createPlannerTicket(request, apiBase, projectId, {
      content: "Sidenav session proof",
      statusId: statuses[0]?.id,
    });

    await bypassOnboarding(page, projectId);

    // The SPA router can briefly render "Not found" before it hydrates; retry until the project
    // navigation (the Tickets entry) is interactable.
    const ticketsNav = page.getByRole("option", { name: "Tickets", exact: true });
    await expect(async () => {
      await page.goto("/");
      await expect(ticketsNav).toBeVisible({ timeout: 5_000 });
    }).toPass({ timeout: 30_000 });

    // Open the tickets board, then the ticket card.
    await ticketsNav.click();
    const card = page.getByTestId("renderer-card").filter({ hasText: "Sidenav session proof" }).first();
    await expect(card).toBeVisible({ timeout: 15_000 });
    await openTicketInMain(page, card);

    // The project navigation stays in place. The ticket's sessions are in its panel.
    await expect(ticketsNav).toBeVisible();
    const panel = await openTicketPanel(page);

    // Create the ticket-anchored refine session while the ticket is open.
    const session = await executePlannerCommand<{ id: string }>(
      request,
      apiBase,
      projectId,
      "refine-ticket",
      { agent: { harnessId: "pstdio.workbench-fixture.harness.fake" } },
      {
        resource: {
          type: "ticket",
          id: ticket.id,
          projectId,
          label: ticket.shorthand,
          extensionId: "pstdio.planner",
        },
      },
    );
    expect(session.id).toBeTruthy();

    // Scoped so we don't false-match the floating Side Panel or any "recent sessions" list.
    const sessionRow = panel.getByText(`Refine ticket: ${ticket.shorthand}`);
    await expect(sessionRow).toBeVisible();

    // Clicking it opens the session in the Side Panel and keeps the ticket in view.
    await sessionRow.click();
    const sidePanel = page.getByTestId("workbench-side-panel-attached");
    await expect(sidePanel).toBeVisible();
    await expect(sidePanel.locator("[data-testid='content-editable'][contenteditable='true']")).toBeVisible();
    await expect(page).toHaveURL(/\/ticket\?resource=/);
    await expect(panel).toBeVisible();
  });
});
