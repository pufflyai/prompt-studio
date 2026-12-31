import { rmSync } from "node:fs";
import { folderProjectInput } from "../helpers/folder-project";
import { homePage } from "../helpers/home-loading";
import { createPlannerTicket } from "../helpers/planner-api";
import { expect, test } from "../scripts/session-test";
import { uiOrigin as apiBase } from "../ui-server";
import { openFloatingSidePanel, verifyFreeFloatingSidePanel } from "./helpers/floating-side-panel";
import { openTicketInMain } from "./helpers/open-ticket-in-main";
import { createGitRepo } from "./helpers/workspace-session-attempt";

const bypassOnboarding = async (page: import("@playwright/test").Page, projectId: string) => {
  await page.addInitScript((selectedProjectId: string) => {
    if (window.parent !== window) return;
    localStorage.setItem("onboarding-complete", "true");
    localStorage.setItem("selected-agent", "pstdio.workbench-fixture.harness.fake");
    localStorage.setItem("dashboard-wb2:selected-project:global", selectedProjectId);
  }, projectId);
};

const createProjectViaApi = async (
  request: import("@playwright/test").APIRequestContext,
  name: string,
  folderPath?: string,
) => {
  const res = await request.post(`${apiBase}/v1/projects`, {
    data: folderProjectInput({ name }, folderPath),
  });
  expect(res.ok()).toBe(true);
  return (await res.json()) as { id: string; name: string };
};

const createWorkspaceViaApi = async (request: import("@playwright/test").APIRequestContext, projectId: string) => {
  const res = await request.post(`${apiBase}/v1/workspaces`, {
    data: { project_id: projectId, provider_id: "pstdio.worktree", params: {} },
  });
  expect(res.ok()).toBe(true);
  return (await res.json()) as { id: string; workspace_shorthand: string };
};

const deleteAllProjects = async (request: import("@playwright/test").APIRequestContext) => {
  const res = await request.get(`${apiBase}/v1/projects/query`);
  expect(res.ok()).toBe(true);
  const projects = (await res.json()).items as { id: string }[];
  for (const project of projects) {
    const del = await request.delete(`${apiBase}/v1/projects/${project.id}`);
    expect(del.ok()).toBe(true);
  }
};

// Critical risk: the floating panel must move visually, including over a live Side iframe.
const verifyMovableSidePanel = async (page: import("@playwright/test").Page, projectId: string) => {
  await bypassOnboarding(page, projectId);
  await page.goto(`/projects/${projectId}`);
  await expect(homePage(page)).toBeVisible();
  const targets = page.locator("[data-side-panel-drop-slot]");
  const viewport = page.viewportSize()!;
  const centerX = async (locator: import("@playwright/test").Locator) => {
    const bounds = (await locator.boundingBox())!;
    return bounds.x + bounds.width / 2;
  };
  const side = await openFloatingSidePanel(page);
  await expect(targets).toHaveCount(0);
  const openHeaderMenu = async () => {
    const bounds = (await side.locator('[data-workbench-panel-header="side"]').boundingBox())!;
    await side.locator('[data-workbench-panel-header="side"]').click({
      button: "right",
      position: { x: bounds.width * 0.65, y: bounds.height / 2 },
    });
  };
  await openHeaderMenu();
  await page.getByRole("menuitem", { name: "Align left", exact: true }).click();
  await expect.poll(() => centerX(side)).toBeLessThan(viewport.width / 3);
  await expect(side).toHaveCSS("transform", "none");
  const panelBounds = (await side.boundingBox())!;
  const bottomGap = viewport.height - panelBounds.y - panelBounds.height;
  // On wide screens the status controls move beside the floating panel.
  const statusItems = page.locator('[data-workbench-region="status"] [data-status-bar-items]');
  await expect(statusItems).toBeVisible();
  await expect
    .poll(async () => (await statusItems.boundingBox())!.x)
    .toBeGreaterThanOrEqual(panelBounds.x + panelBounds.width);
  expect(panelBounds.x).toBeCloseTo(bottomGap, 0);
  const draft = side.getByTestId("content-editable").filter({ visible: true });
  await draft.fill("Keep this draft while moving the panel");
  const header = (await side.locator('[data-workbench-panel-header="side"]').boundingBox())!;
  await page.mouse.move(header.x + header.width * 0.65, header.y + header.height / 2);
  await page.mouse.down();
  await page.mouse.move(header.x + header.width * 0.65 + 32, header.y + header.height / 2, { steps: 4 });
  await expect(targets).toHaveCount(3);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(targets).toHaveCount(0);
  await expect.poll(() => centerX(side)).toBeLessThan(viewport.width / 3);
  await page.mouse.move(header.x + header.width * 0.65, header.y + header.height / 2);
  await page.mouse.down();
  await page.mouse.move((viewport.width * 2) / 3 + 15, header.y + header.height / 2, { steps: 8 });
  await expect(page.locator('[data-side-panel-drop-slot="right"]')).toHaveAttribute("data-drop-active", "true");
  const leftMarker = (await page.locator('[data-side-panel-drop-slot="left"]').boundingBox())!;
  const rightMarker = (await page.locator('[data-side-panel-drop-slot="right"]').boundingBox())!;
  expect(leftMarker.x).toBeCloseTo(bottomGap, 0);
  expect(rightMarker.x + rightMarker.width).toBeCloseTo(viewport.width - bottomGap, 0);
  expect(leftMarker.y + leftMarker.height).toBeCloseTo(panelBounds.y + panelBounds.height, 0);
  await page.mouse.move(viewport.width - 40, header.y + header.height / 2, { steps: 8 });
  await expect(targets).toHaveCount(3);
  await expect(page.locator('[data-side-panel-drop-slot="right"]')).toHaveAttribute("data-drop-active", "true");
  await page.mouse.up();
  await expect(targets).toHaveCount(0);
  await expect.poll(() => centerX(side)).toBeGreaterThan((viewport.width * 2) / 3);
  await expect(draft).toContainText("Keep this draft while moving the panel");
  await openHeaderMenu();
  await page.getByRole("menuitem", { name: "Align center", exact: true }).click();
  await expect.poll(() => centerX(side)).toBeCloseTo(viewport.width / 2, 0);
  await expect(draft).toContainText("Keep this draft while moving the panel");
  await side.getByRole("button", { name: "Close Side Panel", exact: true }).click();
  await page.reload();
  await expect(homePage(page)).toBeVisible();
  await openFloatingSidePanel(page);
  await expect.poll(() => centerX(side)).toBeCloseTo(viewport.width / 2, 0);
  await expect(draft).toContainText("Keep this draft while moving the panel");
};

test.describe("Side Panel sessions", () => {
  let projectId: string;
  const repoDirs: string[] = [];

  test.beforeEach(async ({ request }) => {
    await deleteAllProjects(request);
  });

  test.afterEach(async ({ request }) => {
    try {
      const response = await request.delete(`${apiBase}/v1/projects/${projectId}`);
      expect(response.ok()).toBe(true);
    } finally {
      for (const dir of repoDirs) {
        rmSync(dir, { recursive: true, force: true });
      }
      repoDirs.length = 0;
    }
  });

  test("changes the draft workspace without opening the workspace", async ({ page, request }) => {
    const repoRoot = createGitRepo("pstdio-e2e-side-session-repo-", "side session workspace selection");
    repoDirs.push(repoRoot);
    projectId = (await createProjectViaApi(request, "Side Session Workspace Test Project", repoRoot)).id;
    await bypassOnboarding(page, projectId);

    const workspace = await createWorkspaceViaApi(request, projectId);
    const available = (await (await request.get(`${apiBase}/v1/projects/${projectId}/workspaces`)).json()).items;
    const current = available.find((item: { isDefault: boolean }) => item.isDefault);
    expect(current).toBeTruthy();
    const ticket = await createPlannerTicket(request, apiBase, projectId, {
      content: "Choose a session workspace",
    });

    await page.goto(`/projects/${projectId}`);
    await page.getByRole("option", { name: "Tickets", exact: true }).click();
    await openTicketInMain(page, page.getByText(ticket.content, { exact: true }));
    await expect(page).toHaveURL(/\/extensions\/pstdio\.planner\/ticket\?resource=/);
    const ticketUrl = page.url();

    await page.getByRole("group", { name: "Panel controls" }).getByRole("button", { name: "Show Side Panel" }).click();
    await page.locator('[data-workbench-panel-header="side"]').getByRole("button", { name: "Add panel" }).click();
    await page.getByRole("menuitem", { name: "New session", exact: true }).click();
    const sidePanel = page.getByTestId("workbench-side-panel-attached");
    await expect(sidePanel).toBeVisible();

    // Shared Main menu parity: selecting an existing draft workspace never exposes navigation or creation.
    await expect(sidePanel.getByRole("button", { name: "Open workspace", exact: true })).toHaveCount(0);
    await expect(sidePanel.getByRole("button", { name: "Select device", exact: true })).toHaveCount(0);
    await sidePanel.getByRole("button", { name: "Select workspace", exact: true }).click();
    await expect(page.getByRole("menuitem", { name: "New workspace", exact: true })).toHaveCount(0);
    await page.getByRole("menuitem", { name: workspace.workspace_shorthand, exact: true }).click();

    await expect(sidePanel.getByRole("button", { name: "Open workspace", exact: true })).toHaveCount(0);
    await expect(page).toHaveURL(ticketUrl);
    await expect(page.getByRole("navigation", { name: "breadcrumb" })).not.toContainText(workspace.workspace_shorthand);
    await expect(sidePanel.getByRole("button", { name: "Select workspace", exact: true })).toContainText(
      workspace.workspace_shorthand,
    );
  });

  test("moves the floating panel to the chosen position", async ({ page, request }) => {
    projectId = (await createProjectViaApi(request, "Movable Side Panel")).id;
    await verifyMovableSidePanel(page, projectId);
  });

  test("freely moves and resizes the floating panel without losing its content", async ({ page, request }) => {
    projectId = (await createProjectViaApi(request, "Free floating Side Panel")).id;
    await bypassOnboarding(page, projectId);
    await page.goto(`/projects/${projectId}`);
    await expect(homePage(page)).toBeVisible();
    await verifyFreeFloatingSidePanel(page);
  });
});
