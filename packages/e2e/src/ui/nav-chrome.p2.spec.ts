import { folderProjectInput } from "../helpers/folder-project";
import { createPlannerTicket, getPlannerTicketStatuses } from "../helpers/planner-api";
import { expect, test } from "../scripts/session-test";
import { uiOrigin as apiBase } from "../ui-server";

const deleteAllProjects = async (request: import("@playwright/test").APIRequestContext) => {
  const response = await request.get(`${apiBase}/v1/projects`);
  expect(response.ok()).toBe(true);
  for (const project of (await response.json()) as Array<{ id: string }>) {
    expect((await request.delete(`${apiBase}/v1/projects/${project.id}`)).ok()).toBe(true);
  }
};

const createProject = async (request: import("@playwright/test").APIRequestContext, folderPath?: string) => {
  const response = await request.post(`${apiBase}/v1/projects`, {
    data: folderProjectInput({ name: "PS-167 Nav Chrome" }, folderPath),
  });
  expect(response.ok()).toBe(true);
  return (await response.json()) as { id: string };
};

const prepareDashboard = async (page: import("@playwright/test").Page, projectId: string) => {
  await page.addInitScript((selectedProjectId: string) => {
    localStorage.setItem("onboarding-complete", "true");
    localStorage.setItem("selected-agent", "pstdio.workbench-fixture.harness.fake");
    localStorage.setItem("dashboard-wb2:selected-project:global", selectedProjectId);
  }, projectId);
  await page.setViewportSize({ width: 1280, height: 720 });
};

test("keeps project and panel controls above page navigation", async ({ page, request }) => {
  test.setTimeout(45_000);
  await deleteAllProjects(request);
  const project = await createProject(request);
  const statuses = await getPlannerTicketStatuses(request, apiBase, project.id);
  const backlog = statuses.find((status) => status.name.toLowerCase() === "backlog");
  expect(backlog).toBeDefined();
  const ticket = await createPlannerTicket(request, apiBase, project.id, {
    content: "Own navigation chrome",
    statusId: backlog!.id,
  });
  await prepareDashboard(page, project.id);
  await page.goto(`/projects/${project.id}/tickets`);

  const nav = page
    .locator('[data-workbench-region="nav"]')
    .filter({ has: page.getByRole("button", { name: "Navigate back" }) })
    .first();
  await expect(nav).toBeVisible();
  await page.getByRole("option", { name: "Tickets", exact: true }).click();
  await expect(page.getByText("Own navigation chrome", { exact: true })).toBeVisible();

  const back = nav.getByRole("button", { name: "Navigate back" });
  const forward = nav.getByRole("button", { name: "Navigate forward" });
  const appHeader = page.getByRole("banner", { name: "App header", exact: true });
  const controls = appHeader.getByRole("group", { name: "Panel controls" });
  const showSecondary = controls.getByRole("button", { name: "Show Bottom Panel" });

  await expect(
    page.locator('[data-workbench-region="status"]').getByRole("group", { name: "Panel controls" }),
  ).toHaveCount(0);
  await expect(appHeader.getByRole("button", { name: "Switch project", exact: true })).toBeVisible();
  await expect(nav.getByRole("button", { name: "Switch project", exact: true })).toHaveCount(0);
  await expect(nav.getByRole("group", { name: "Panel controls" })).toHaveCount(0);
  await expect(back).toBeVisible();
  await expect(forward).toBeVisible();
  await expect(nav.locator("[data-workbench-breadcrumb-action-slot]")).toBeVisible();
  await expect(page.locator("[data-view-companions] [data-view-location]")).toHaveCount(0);
  await expect(controls.getByRole("button", { name: "Hide Sidenav", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(showSecondary).toHaveAttribute("aria-pressed", "false");
  await showSecondary.click();
  const secondary = controls.getByRole("button", { name: "Hide Bottom Panel" });
  await expect(secondary).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("workbench-side-panel-floating")).toBeHidden();
  // A session can be started from any project location, so the Tickets board offers the
  // Side Panel exactly as the Workspaces view does. Global controls stay in host chrome.
  await expect(controls.getByRole("button", { name: "Show Side Panel" })).toHaveAttribute("aria-pressed", "false");

  // App controls and page navigation each have a single owner.
  await expect(page.getByRole("button", { name: "Navigate back", exact: true })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Navigate forward", exact: true })).toHaveCount(1);
  await expect(page.getByRole("group", { name: "Panel controls" })).toHaveCount(1);

  const sidenavSeparator = page.getByRole("separator", { name: "Resize sidenav" });
  await expect(sidenavSeparator).toBeVisible();
  await sidenavSeparator.press("Home");
  const closedSidenav = controls.getByRole("button", { name: "Show Sidenav" });
  await expect(closedSidenav).toHaveAttribute("aria-pressed", "false");

  const ticketCard = page
    .getByRole("region", { name: "Main", exact: true })
    .getByRole("button", { name: "Own navigation chrome", exact: true });
  await ticketCard.click();
  const ticketTitle = `${ticket.shorthand} Own navigation chrome`;
  const breadcrumb = nav.getByRole("navigation", { name: "breadcrumb", exact: true });
  const ticketBreadcrumb = breadcrumb.getByRole("link", { name: ticketTitle, exact: true });
  const ticketPreview = page
    .getByRole("banner", { name: "Side panel header", exact: true })
    .getByRole("tab", { name: ticketTitle, exact: true });
  await expect(ticketPreview).toBeVisible();
  await expect(ticketPreview).toHaveAttribute("aria-selected", "true");
  await expect(ticketCard).toBeVisible();
  await ticketPreview.click({ trial: true });
  const tabBounds = (await ticketPreview.boundingBox())!;
  const tabCenter = { x: tabBounds.x + tabBounds.width / 2, y: tabBounds.y + tabBounds.height / 2 };
  await page.mouse.move(tabCenter.x, tabCenter.y);
  await page.mouse.down();
  await page.mouse.move(tabCenter.x - 12, tabCenter.y, { steps: 3 });
  const mainDrop = page.locator('[data-workbench-tab-drop="main"]');
  await expect(mainDrop).toBeVisible();
  const dropBounds = (await mainDrop.boundingBox())!;
  await page.mouse.move(dropBounds.x + dropBounds.width / 2, dropBounds.y + dropBounds.height / 2, { steps: 10 });
  await expect(mainDrop.and(page.locator("[data-drop-active]"))).toBeVisible();
  await page.mouse.up();
  await expect(ticketBreadcrumb).toBeVisible();
  await expect(back).toBeEnabled();
  await expect(forward).toBeDisabled();
  await back.click();
  await expect(breadcrumb.getByText("Tickets", { exact: true })).toBeVisible();
  await expect(ticketCard).toBeVisible();
  await expect(ticketBreadcrumb).toHaveCount(0);
  await expect(forward).toBeEnabled();
  await expect(closedSidenav).toBeVisible();

  await closedSidenav.focus();
  await expect(closedSidenav).toBeFocused();
  await closedSidenav.press("Enter");
  await expect(sidenavSeparator).toBeVisible();
  await expect(controls.getByRole("button", { name: "Hide Sidenav", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  await forward.click();
  await expect(ticketBreadcrumb).toBeVisible();
  await expect(controls.getByRole("button", { name: "Hide Sidenav", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  const side = controls.getByRole("button", { name: "Show Side Panel" });
  await expect(side).toHaveAttribute("aria-pressed", "false");

  await side.click();
  const openSide = controls.getByRole("button", { name: "Hide Side Panel" });
  await expect(openSide).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("workbench-side-panel-attached")).toBeVisible();
  await expect(ticketPreview).toHaveCount(0);
  await page.locator('[data-workbench-panel-header="side"]').getByRole("button", { name: "Add panel" }).click();
  await page.getByRole("menuitem", { name: "New session", exact: true }).click();
  const draft = "Keep this draft while the Side Panel moves";
  const attachedSession = page.getByTestId("workbench-side-panel-attached");
  const chatInput = attachedSession.locator("[data-testid='content-editable'][contenteditable='true']").last();
  await chatInput.fill(draft);
  const sideRegionNode = await attachedSession.getByRole("region", { name: "Side Panel" }).elementHandle();
  const chatInputNode = await chatInput.elementHandle();
  expect(sideRegionNode).not.toBeNull();
  expect(chatInputNode).not.toBeNull();
  await openSide.click();
  const closedSide = controls.getByRole("button", { name: "Show Side Panel" });
  await expect(closedSide).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByTestId("workbench-side-panel-floating")).toBeHidden();
  await expect(attachedSession).not.toBeVisible();

  await closedSide.click();
  await expect(attachedSession).toBeVisible();
  await expect(chatInput).toHaveText(draft);
  await attachedSession.getByRole("button", { name: "Float Side Panel" }).click();
  const floatingSession = page.getByTestId("workbench-side-panel-floating");
  await expect(floatingSession).toBeVisible();
  await expect(floatingSession.locator("[data-testid='content-editable'][contenteditable='true']").last()).toHaveText(
    draft,
  );
  expect(
    await floatingSession
      .getByRole("region", { name: "Side Panel" })
      .evaluate((node, original) => node === original, sideRegionNode),
  ).toBe(true);
  expect(await chatInputNode!.evaluate((element) => element.isConnected)).toBe(true);
  await floatingSession.getByRole("button", { name: "Close Side Panel" }).click();
  await expect(floatingSession).toBeHidden();
  await expect(closedSide).toHaveAttribute("aria-pressed", "false");

  await closedSide.click();
  await attachedSession.getByRole("button", { name: "Float Side Panel" }).click();
  await floatingSession.getByRole("button", { name: "Reattach Side Panel" }).click();
  await expect(attachedSession).toBeVisible();
  await expect(floatingSession).toBeHidden();
  await expect(chatInput).toHaveText(draft);
  expect(await chatInputNode!.evaluate((element) => element.isConnected)).toBe(true);
});

test("keeps the Secondary Panel closed from Workspaces until requested", async ({ page, request }) => {
  await deleteAllProjects(request);
  const project = await createProject(request);
  await prepareDashboard(page, project.id);
  await page.goto(`/projects/${project.id}/tickets`);

  const controls = page.getByRole("group", { name: "Panel controls" });
  const showSecondary = controls.getByRole("button", { name: "Show Bottom Panel" });
  await expect(showSecondary).toHaveAttribute("aria-pressed", "false");

  await page.goto(`/projects/${project.id}/extensions/pstdio.pstdio-workspaces/workspaces`);
  await expect(
    page
      .getByRole("region", { name: "Main", exact: true })
      .getByRole("option")
      .filter({ hasText: "Project folder" })
      .first(),
  ).toBeVisible();
  await expect(showSecondary).toHaveAttribute("aria-pressed", "false");
  await showSecondary.click();

  await expect(controls.getByRole("button", { name: "Hide Bottom Panel" })).toHaveAttribute("aria-pressed", "true");
  const secondaryPanel = page.locator('[data-workbench-region="secondary"]');
  await expect(secondaryPanel).toBeVisible();
  await expect(secondaryPanel.getByRole("button", { name: "Add panel" })).toBeVisible();
});
