import { folderProjectInput } from "../helpers/folder-project";
import { revealTreeEntry } from "../helpers/tree-entry";
import { expect, type Locator, mergeTests, type Page, test as sessionTest } from "../scripts/session-test";
import { uiOrigin as apiBase } from "../ui-server";
import { test as notificationTest } from "./helpers/notification-settings";
import { openSidenavPanelMenu, showSidenavEntry } from "./helpers/sidenav-navigation";

const test = mergeTests(notificationTest, sessionTest);
test.use({ notificationsEnabled: true });

// Host rows lead each slot; Home is an ordinary extension row after them.
const allSectionRowNames = ["Search", "Home", "Notifications", "Sessions", "Tickets", "Files", "Workspaces"] as const;
const withoutWorkspaces = allSectionRowNames.filter((name) => name !== "Workspaces");

const createProject = async (request: import("@playwright/test").APIRequestContext, folderPath?: string) => {
  const response = await request.post(`${apiBase}/v1/projects`, {
    data: folderProjectInput({ name: "PS-174 Sidenav" }, folderPath),
  });
  expect(response.ok()).toBe(true);
  return (await response.json()) as { id: string };
};

const createSession = async (
  request: import("@playwright/test").APIRequestContext,
  projectId: string,
  title: string,
) => {
  const response = await request.post(`${apiBase}/v1/sessions`, {
    data: {
      project_id: projectId,
      title,
      prompt: title,
      agent: "pstdio.workbench-fixture.harness.fake",
    },
  });
  expect(response.ok()).toBe(true);
};

const waitForTicketsExtension = async (request: import("@playwright/test").APIRequestContext, projectId: string) => {
  await expect
    .poll(
      async () => {
        const response = await request.get(`${apiBase}/v1/projects/${projectId}/extensions/ui`);
        if (!response.ok()) return false;
        const metadata = (await response.json()) as { views?: Array<{ id: string; body?: { kind?: string } }> };
        return (
          metadata.views?.some((view) => view.id === "pstdio.planner.view.tickets" && view.body?.kind === "kanban") ??
          false
        );
      },
      { timeout: 30_000 },
    )
    .toBe(true);
};

const prepareDashboard = async (page: Page, projectId: string) => {
  await page.addInitScript((selectedProjectId: string) => {
    localStorage.setItem("onboarding-complete", "true");
    localStorage.setItem("selected-agent", "pstdio.workbench-fixture.harness.fake");
    localStorage.setItem("dashboard-wb2:selected-project:global", selectedProjectId);
  }, projectId);
  await page.setViewportSize({ width: 1280, height: 720 });
};

const row = (sidenav: Locator, name: (typeof allSectionRowNames)[number]) =>
  name === "Workspaces" || name === "Notifications"
    ? sidenav
        .getByRole("option", {
          name: new RegExp(`^${name}(?:\\s|$)`),
        })
        .first()
    : sidenav.getByRole("option", { name, exact: true }).first();

const projectControl = (page: Page) =>
  page.getByRole("banner", { name: "App header", exact: true }).getByRole("button", { name: /PS-174 Sidenav$/ });

const expectSidenavSections = async (
  sidenav: Locator,
  visibleNames: readonly (typeof allSectionRowNames)[number][] = allSectionRowNames,
) => {
  const rows = visibleNames.map((name) => row(sidenav, name));
  const topEdges: number[] = [];
  for (const sectionRow of rows) {
    await revealTreeEntry(sidenav.page(), sidenav, sectionRow);
    await expect(sectionRow).toBeVisible({ timeout: 30_000 });
    topEdges.push(
      await sectionRow.evaluate(
        (element) =>
          element.getBoundingClientRect().top +
          (element.closest('[data-scope="scroll-area"][data-part="viewport"]')?.scrollTop ?? 0),
      ),
    );
  }
  expect(topEdges).toEqual([...topEdges].sort((left, right) => left - right));
  await sidenav.locator('[data-scope="scroll-area"][data-part="viewport"]').evaluateAll((elements) => {
    for (const element of elements) element.scrollTop = 0;
  });
  await expect(sidenav.locator('[data-workbench-panel-header="sidenav"]')).toHaveCount(0);
  await expect(sidenav.getByRole("tablist")).toHaveCount(0);
};

test("removes and restores owner-scoped collections across project and session pages", async ({ page, request }) => {
  test.setTimeout(75_000);
  const project = await createProject(request);
  await waitForTicketsExtension(request, project.id);
  await createSession(request, project.id, "Existing sidenav session");
  await prepareDashboard(page, project.id);
  await page.goto(`/projects/${project.id}`);

  const sidenav = page.locator('[data-workbench-region="sidenav"]');
  await row(sidenav, "Tickets").click();
  const nav = page.locator('[data-workbench-region="nav"]');
  const projectButton = projectControl(page);
  await expect(projectButton).toBeVisible({ timeout: 30_000 });
  const projectBox = await projectButton.boundingBox();
  const breadcrumbBox = await nav.getByRole("navigation", { name: "breadcrumb" }).boundingBox();
  expect(projectBox).not.toBeNull();
  expect(breadcrumbBox).not.toBeNull();
  expect(projectBox!.y + projectBox!.height).toBeLessThanOrEqual(breadcrumbBox!.y);
  await expectSidenavSections(sidenav);

  // Project chrome persists; virtualized tree rows may unmount while scrolling.
  const stableProjectButton = await projectButton.elementHandle();
  expect(stableProjectButton).toBeTruthy();

  await (await showSidenavEntry(page, "Workspaces")).click();
  await expect(
    page.getByRole("navigation", { name: "breadcrumb" }).getByText("Workspaces", { exact: true }),
  ).toBeVisible();
  await expectSidenavSections(sidenav, allSectionRowNames);
  expect(await stableProjectButton!.evaluate((node) => node.isConnected)).toBe(true);

  const workspacesUrl = page.url();
  await row(sidenav, "Sessions").click();
  await expect(
    page.getByRole("navigation", { name: "breadcrumb" }).getByText("Workspaces", { exact: true }),
  ).toBeVisible();
  await expect(page).toHaveURL(workspacesUrl);
  await expect(sidenav.locator('[data-tree-list-node-id="sessions"]')).toHaveCount(0);
  await expect(sidenav.locator("[data-tree-list-node-id]").first()).toHaveAccessibleName("Search");
  await expect(row(sidenav, "Home")).toBeVisible();
  const widget = page.locator('[data-workbench-panel="side"]');
  await expect(widget.getByText("Today", { exact: true })).toBeVisible();
  await expect(widget.getByRole("option", { name: "Existing sidenav session", exact: true })).toBeVisible();
  await expect(sidenav.getByRole("option", { name: "Existing sidenav session", exact: true })).toHaveCount(0);
  await expect(sidenav.getByRole("button", { name: "Help", exact: true })).toBeVisible();
  await expect(sidenav.getByRole("option", { name: "Settings", exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Navigate back" }).click();
  await expect(page).toHaveURL(/\/tickets$/);
  await expectSidenavSections(sidenav, allSectionRowNames);
  await row(sidenav, "Tickets").click();
  await expect(row(sidenav, "Tickets")).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("button", { name: "Create row", exact: true })).toBeVisible();
  await expectSidenavSections(sidenav, allSectionRowNames);
});

test("customizes the Sidenav and persists section visibility", async ({ page, request }) => {
  const project = await createProject(request);
  await waitForTicketsExtension(request, project.id);
  await prepareDashboard(page, project.id);
  await page.goto(`/projects/${project.id}`);

  const sidenav = page.locator('[data-workbench-region="sidenav"]');
  await expect(projectControl(page)).toBeVisible({ timeout: 30_000 });
  await expectSidenavSections(sidenav);

  await openSidenavPanelMenu(page);
  await page.getByRole("menuitem", { name: "Hide/show items" }).click();
  const visibilityDialog = page.getByRole("dialog", { name: "Hide/show items" });
  const hide = (name: string) => visibilityDialog.getByRole("button", { name: `Hide ${name}`, exact: true });
  const show = (name: string) => visibilityDialog.getByRole("button", { name: `Show ${name}`, exact: true });
  const underlyingRow = (name: string) => sidenav.locator('[role="option"]').filter({ hasText: name });
  await expect(page.getByRole("textbox", { name: "Search navigation items" })).toBeFocused();
  await expect(hide("Search")).toBeVisible();
  await expect(
    visibilityDialog
      .getByRole("list", { name: "Project Workspaces", exact: true })
      .getByRole("button", { name: "Hide Workspaces", exact: true }),
  ).toBeVisible();
  for (const name of ["Header", "Navigation", "Footer"]) {
    await expect(hide(name)).toBeVisible();
  }
  await hide("Workspaces").click();
  await expect(underlyingRow("Workspaces")).toHaveCount(0);
  await show("Workspaces").click();
  await expect(underlyingRow("Workspaces")).toHaveCount(1);
  await hide("Workspaces").click();
  await expect(underlyingRow("Workspaces")).toHaveCount(0);
  await hide("Search").click();
  await expect(underlyingRow("Search")).toHaveCount(0);
  await show("Search").click();
  await expect(underlyingRow("Search")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(visibilityDialog).toBeHidden();

  await openSidenavPanelMenu(page);
  await page.getByRole("menuitem", { name: "Hide/show items" }).click();
  await hide("Tickets").click();
  await expect(underlyingRow("Tickets")).toHaveCount(0);
  await show("Tickets").click();
  await expect(underlyingRow("Tickets")).toHaveCount(1);
  await page.keyboard.press("Escape");

  await page.reload();
  await expectSidenavSections(sidenav, withoutWorkspaces);
  await expect(row(sidenav, "Workspaces")).toHaveCount(0);

  await openSidenavPanelMenu(page);
  await page.getByRole("menuitem", { name: "Hide/show items" }).click();
  const query = page.getByRole("textbox", { name: "Search navigation items" });
  await query.fill("unmatched label");
  await expect(page.getByText("No matching navigation items")).toBeVisible();
  await query.fill("Workspaces");
  await expect(show("Workspaces")).toBeVisible();
  await expect(hide("Search")).toBeHidden();
  await query.clear();
  await hide("Search").click();
  await expect(underlyingRow("Search")).toHaveCount(0);
  await page.getByRole("button", { name: "Reset to default", exact: true }).click();
  await expect(underlyingRow("Search")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(visibilityDialog).toBeHidden();
  await expectSidenavSections(sidenav);

  const resetTopEdges = await Promise.all(
    [row(sidenav, "Search"), row(sidenav, "Notifications")].map(async (item) => (await item.boundingBox())!.y),
  );
  expect(resetTopEdges[0]).toBeLessThan(resetTopEdges[1]);
});
