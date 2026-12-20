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
  await expect(sidenav.getByText("Today", { exact: true })).toBeVisible();
  await expect(sidenav.getByRole("option", { name: "Existing sidenav session", exact: true })).toBeVisible();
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

test("moves rows back into an emptied header or footer", async ({ page, request }) => {
  const project = await createProject(request);
  await waitForTicketsExtension(request, project.id);
  await prepareDashboard(page, project.id);
  // Keep enough real overflow to scroll a content row through the held pointer.
  await page.setViewportSize({ width: 1280, height: 480 });
  await page.goto(`/projects/${project.id}`);
  const sidenav = page.locator('[data-workbench-region="sidenav"]');
  const option = (name: string) => sidenav.getByRole("option", { name, exact: true });
  const zone = sidenav.locator("[data-tree-list-empty-drop-zone]");
  await expect(option("Tickets")).toBeVisible({ timeout: 30_000 });
  await showSidenavEntry(page, "Workspaces");
  const lowerHalfOf = (target: Locator) => async () => {
    const box = (await target.boundingBox())!;
    return box.y + box.height * 0.75;
  };
  const middleOf = (target: Locator) => async () => {
    await expect(target).toHaveCount(1);
    await target.scrollIntoViewIfNeeded();
    const box = (await target.boundingBox())!;
    return box.y + box.height / 2;
  };
  const emptyTarget = middleOf(zone);
  const drag = async (source: Locator, targetY: () => Promise<number>, scrollingTarget?: Locator) => {
    if (scrollingTarget) {
      // Leave room for the target to move while the pointer is held down.
      const scrollReserve = 20;
      const maxScroll = await scrollingTarget.evaluate((element, reserve) => {
        const viewport = element.closest('[data-scope="scroll-area"][data-part="viewport"]')!;
        const max = viewport.scrollHeight - viewport.clientHeight;
        viewport.scrollTop = max - reserve;
        return max;
      }, scrollReserve);
      expect(maxScroll).toBeGreaterThan(scrollReserve);
    }
    await revealTreeEntry(page, sidenav, source);
    await expect
      .poll(() =>
        source.evaluate((element) => {
          const box = element.getBoundingClientRect();
          return (
            document
              .elementFromPoint(box.x + 40, box.y + box.height / 2)
              ?.closest("[data-tree-list-node-id]")
              ?.getAttribute("data-tree-list-node-id") === element.getAttribute("data-tree-list-node-id")
          );
        }),
      )
      .toBe(true);
    if (scrollingTarget) {
      const geometry = await scrollingTarget.evaluate((element) => {
        const viewport = element.closest('[data-scope="scroll-area"][data-part="viewport"]')!;
        const bounds = viewport.getBoundingClientRect();
        const row = element.getBoundingClientRect();
        return { y: row.y + row.height * 0.75, top: bounds.top, bottom: bounds.bottom, height: bounds.height };
      });
      expect(geometry.y).toBeGreaterThan(geometry.top + geometry.height * 0.2 + 2);
      expect(geometry.y).toBeLessThan(geometry.bottom - geometry.height * 0.2 - 2);
    }
    const from = (await source.boundingBox())!;
    await page.mouse.move(from.x + 40, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + 40, from.y + from.height / 2 + 8, { steps: 4 });
    const destinationY = await targetY();
    await page.mouse.move(from.x + 40, destinationY, { steps: 12 });
    if (scrollingTarget) {
      // Reproduce a scroll leaving the sampled destination on the row boundary.
      const boundary = await scrollingTarget.evaluate((element, pointerY) => {
        const viewport = element.closest('[data-scope="scroll-area"][data-part="viewport"]')!;
        const delta = element.getBoundingClientRect().bottom - pointerY;
        const before = viewport.scrollTop;
        viewport.scrollTop += delta;
        return { bottom: element.getBoundingClientRect().bottom, before, after: viewport.scrollTop };
      }, destinationY);
      expect(boundary.after).not.toBe(boundary.before);
      expect(boundary.bottom).toBe(destinationY);
      await page.evaluate(
        () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
      );
      await page.mouse.move(from.x + 41, destinationY);
    }
    // Scrolling during traversal can move the row away from the sampled point.
    const finalY = await targetY();
    await page.mouse.move(from.x + 40, finalY);
    // A preview from traversal can still be mounted. Let the final pointer move
    // reach the drag monitor and paint before checking the drop and releasing it.
    await page.evaluate(
      () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
    );
    if (scrollingTarget) {
      expect(
        await scrollingTarget.evaluate(
          (element, point) => {
            // The moving row ignores pointer events. Its stationary drop box owns the hit.
            const host = element.closest("[data-tree-list-sortable-id]");
            return Boolean(
              host && host === document.elementFromPoint(point.x, point.y)?.closest("[data-tree-list-sortable-id]"),
            );
          },
          { x: from.x + 40, y: finalY },
        ),
      ).toBe(true);
    }
    if (targetY === emptyTarget) {
      await expect(zone).toBeVisible();
      await expect(sidenav.locator("[data-tree-list-drop-group]")).toHaveCount(0);
    } else {
      // After the first drop the next slot can belong to a loose row, outside the labelled group.
      const content = sidenav
        .getByRole("listbox")
        .filter({ has: page.getByRole("option", { name: "Workspaces", exact: true }) });
      await expect(content.locator("[data-tree-preview]").first()).toBeAttached();
    }
    await page.mouse.up();
    // dnd-kit swallows clicks for 50ms after a drop so the drop is not also a click.
    await page.waitForTimeout(100);
  };

  await drag(option("Home"), lowerHalfOf(option("Workspaces")));
  await drag(option("Search"), lowerHalfOf(option("Workspaces")));
  await expect(sidenav.locator("[data-tree-list-node-id]").first()).not.toHaveAttribute(
    "data-tree-list-node-id",
    "search",
  );
  await expect(zone).toHaveCount(0);
  // Keep three content rows below Workspaces so the held-pointer scroll stays outside auto-scroll's edge band.
  await drag(sidenav.getByRole("button", { name: "Help", exact: true }), lowerHalfOf(option("Workspaces")));
  await drag(option("Extensions"), lowerHalfOf(option("Workspaces")));
  await drag(option("Search"), emptyTarget);
  await expect(sidenav.locator("[data-tree-list-node-id]").first()).toHaveAttribute("data-tree-list-node-id", "search");

  await drag(option("Settings"), lowerHalfOf(option("Workspaces")), option("Workspaces"));
  const contentListbox = await option("Workspaces").evaluateHandle((element) => element.closest('[role="listbox"]'));
  expect(
    await option("Settings").evaluate(
      (element, content) => element.closest('[role="listbox"]') === content,
      contentListbox,
    ),
  ).toBe(true);
  await drag(option("Settings"), emptyTarget);
  expect(
    await option("Settings").evaluate(
      (element, content) => element.closest('[role="listbox"]') === content,
      contentListbox,
    ),
  ).toBe(false);
  await expect(
    sidenav.getByRole("listbox").last().getByRole("option", { name: "Settings", exact: true }),
  ).toBeVisible();
});
