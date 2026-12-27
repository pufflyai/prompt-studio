import { rmSync } from "node:fs";
import { folderProjectInput } from "../helpers/folder-project";
import { createPlannerTicket, getPlannerTicketStatuses, startPlannerWork } from "../helpers/planner-api";
import { type APIRequestContext, expect, type Page, test } from "../scripts/session-test";
import { uiOrigin as apiBase } from "../ui-server";
import { openTicketInMain, openTicketPanel } from "./helpers/open-ticket-in-main";
import { createGitRepo } from "./helpers/workspace-session-attempt";

const createProject = async (request: APIRequestContext, folderPath?: string) => {
  const response = await request.post(`${apiBase}/v1/projects`, {
    data: folderProjectInput({ name: "PS-173 Resource Hierarchy" }, folderPath),
  });
  expect(response.ok()).toBe(true);
  return (await response.json()) as { id: string };
};

const prepareDashboard = async (page: Page, projectId: string) => {
  await page.addInitScript(
    ({ selectedProjectId }) => {
      localStorage.setItem("onboarding-complete", "true");
      localStorage.setItem("selected-agent", "pstdio.workbench-fixture.harness.fake");
      localStorage.setItem("dashboard-wb2:selected-project:global", selectedProjectId);
      localStorage.setItem(
        `pstdio-project-settings/projects/${selectedProjectId}/values`,
        JSON.stringify({
          state: {
            lastSelectedAgent: "pstdio.workbench-fixture.harness.fake",
            lastSelectedModels: [],
            lastSelectedBranches: [],
            sessionModalState: "closed",
            selectedSessionId: null,
          },
          version: 0,
        }),
      );
    },
    { selectedProjectId: projectId },
  );
};

test("navigates ticket ancestry to a linked workspace and back", async ({ page, request }) => {
  test.slow();
  const repoRoot = createGitRepo("pstdio-ps-173-", "resource hierarchy e2e");
  let projectId: string | undefined;
  const failures: unknown[] = [];
  try {
    const project = await createProject(request, repoRoot);
    projectId = project.id;
    const statuses = await getPlannerTicketStatuses(request, apiBase, project.id);
    const statusId = (statuses.find((status) => status.isDefault) ?? statuses[0])?.id;
    const root = await createPlannerTicket(request, apiBase, project.id, {
      content: "PS-173 hierarchy root",
      statusId,
    });
    const parent = await createPlannerTicket(request, apiBase, project.id, {
      content: "PS-173 hierarchy parent",
      statusId,
      parentId: root.id,
    });
    const child = await createPlannerTicket(request, apiBase, project.id, {
      content: "PS-173 hierarchy child",
      statusId,
      parentId: parent.id,
    });
    const attempt = await startPlannerWork(request, apiBase, project.id, {
      ticketId: child.id,
    });

    await prepareDashboard(page, project.id);
    await page.goto(`/projects/${project.id}/`);
    await page.getByRole("option", { name: "Tickets", exact: true }).click();
    const rootCard = page.getByTestId("renderer-card").filter({ hasText: root.title }).first();
    await expect(rootCard).toBeVisible({ timeout: 30_000 });
    await openTicketInMain(page, rootCard.getByText(root.title, { exact: true }));

    // Parents, children and workspaces are in the open ticket's panel.
    const links = await openTicketPanel(page);
    const breadcrumb = page.getByRole("navigation", { name: "breadcrumb" });
    await expect(links.getByRole("option", { name: new RegExp(parent.shorthand) })).toBeVisible({
      timeout: 30_000,
    });
    await links.getByRole("option", { name: new RegExp(parent.shorthand) }).click();
    await expect(links.getByRole("option", { name: new RegExp(child.shorthand) })).toBeVisible();
    await links.getByRole("option", { name: new RegExp(child.shorthand) }).click();

    await expect(breadcrumb).toContainText(root.shorthand);
    await expect(breadcrumb).toContainText(parent.shorthand);
    await expect(breadcrumb).toContainText(child.shorthand);
    for (const name of ["New file", "Create workspace"])
      await expect(links.getByRole("button", { name, exact: true, includeHidden: true })).toHaveCount(1);

    const workspaceRow = links.getByRole("option", {
      name: new RegExp(attempt.workspace.workspace_shorthand),
    });
    await expect(workspaceRow).toBeVisible();
    await workspaceRow.click();

    // A ticket's linked workspace previews in Side, so Main keeps the ticket and its ancestry.
    const side = page.locator('[data-workbench-region="side"]');
    await expect(
      page.locator('[data-workbench-panel-header="side"]').getByRole("tab", { selected: true }),
    ).toBeVisible();
    await expect(breadcrumb).toContainText(root.shorthand);
    await expect(breadcrumb).toContainText(parent.shorthand);
    await expect(breadcrumb).toContainText(child.shorthand);
    await expect(workspaceRow).toBeVisible();

    // The narrow preview starts in Files and switches to the document in Side.
    const tree = side.getByRole("region", { name: "Files", exact: true });
    await tree.getByRole("option", { name: /^README\.md/ }).click();
    await expect(side).toContainText(/resource\s+hierarchy\s+e2e/);
    await expect(page).not.toHaveURL(/document=/);
    await expect(breadcrumb).toContainText(root.shorthand);
    await expect(breadcrumb).toContainText(child.shorthand);
    await expect(
      page.locator('[data-workbench-tab-tray="main"]').getByRole("tab", { name: "Workspaces", exact: true }),
    ).toHaveCount(0);
    for (const name of ["New file", "Create workspace"])
      await expect(links.getByRole("button", { name, exact: true, includeHidden: true })).toHaveCount(1);
  } catch (error) {
    failures.push(error);
  }
  try {
    await page.close();
  } catch (error) {
    failures.push(error);
  }
  try {
    if (projectId) {
      const deleted = await request.delete(`/v1/projects/${projectId}`);
      expect(deleted.ok(), await deleted.text()).toBe(true);
    }
    // Failed owner release must retain the checkout instead of racing active writers.
    rmSync(repoRoot, { recursive: true, force: true });
  } catch (error) {
    failures.push(new Error(`Could not release hierarchy fixture at ${repoRoot}`, { cause: error }));
  }
  if (failures.length === 1) throw failures[0];
  if (failures.length > 1) {
    for (const failure of failures) console.error(failure);
    throw new AggregateError(failures, `Hierarchy fixture failures: ${failures.map(String).join("; ")}`);
  }
});
