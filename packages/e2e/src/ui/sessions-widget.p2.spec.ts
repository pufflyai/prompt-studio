import { folderProjectInput } from "../helpers/folder-project";
import { expect, test } from "../scripts/session-test";
import { uiOrigin } from "../ui-server";

const setWidget = (request: Parameters<Parameters<typeof test>[2]>[0]["request"], enabled: boolean) =>
  request.patch(`${uiOrigin}/v1/settings`, { data: { sessions_widget_enabled: enabled } });

test("the Sessions widget pins, unpins and opens sessions in Side and Main", async ({ page, request }) => {
  const response = await request.post(`${uiOrigin}/v1/projects`, {
    data: folderProjectInput({ name: "Sessions widget" }),
  });
  expect(response.ok()).toBe(true);
  const project = await response.json();
  for (const title of ["Plan release", "Research"]) {
    const session = await request.post(`${uiOrigin}/v1/sessions`, {
      data: { project_id: project.id, title, prompt: title, agent: "pstdio.workbench-fixture.harness.fake" },
    });
    expect(session.ok()).toBe(true);
  }
  expect((await setWidget(request, true)).ok()).toBe(true);
  try {
    await page.addInitScript(() => localStorage.setItem("onboarding-complete", "true"));
    // Opening should reuse the first page even when another read would be slow.
    const widgetBody = "**/pstdio.session-browser.view.widget-list.tree.body/execute";
    const [firstPage] = await Promise.all([
      page.waitForResponse(widgetBody, { timeout: 30000 }),
      page.goto(`/projects/${project.id}`),
    ]);
    expect(firstPage.ok()).toBe(true);
    // The widget replaces the Sessions navigation item.
    const sidenav = page.locator('[data-workbench-region="sidenav"]');
    await expect(sidenav.getByRole("option", { name: "Home", exact: true })).toBeVisible();
    await expect(sidenav.getByRole("option", { name: "Sessions", exact: true })).toHaveCount(0);
    const widget = page.locator("[data-status-bar-item='pstdio.session-browser.status-bar-item.sessions']");
    const popover = page
      .locator("[data-scope='popover'][data-part='content']")
      .filter({ has: page.getByRole("button", { name: "New session", exact: true }) });
    const open = async () => {
      if (!(await popover.isVisible())) await widget.click();
      await expect(popover).toBeVisible();
    };
    const row = (name: string) => popover.getByRole("option", { name, exact: true });
    const resume = Promise.withResolvers<void>();
    const hold = async (route: import("@playwright/test").Route) => {
      await resume.promise;
      await route.continue();
    };
    await page.route(widgetBody, hold);
    try {
      await open();
      await expect(row("Plan release")).toBeVisible();
    } finally {
      resume.resolve();
      await page.unroute(widgetBody, hold);
    }
    await expect(popover.getByText("No pinned sessions", { exact: true })).toBeVisible();

    // Dragging onto the empty Pinned group pins at once; dragging back onto history unpins.
    await row("Plan release").dragTo(popover.getByText("No pinned sessions", { exact: true }));
    await expect(popover.getByText("No pinned sessions", { exact: true })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(popover).toBeHidden();
    await page.keyboard.press("Alt+Shift+Space");
    await page.keyboard.press("g");
    await page.keyboard.press("s");
    await expect(popover).toBeFocused();
    await expect(row("Plan release")).toBeVisible();
    await page.keyboard.press("ArrowDown");
    await expect(row("Plan release")).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(row("Research")).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(row("Plan release")).toBeFocused();
    await row("Plan release").dragTo(popover.getByText("Today", { exact: true }));
    await expect(popover.getByText("No pinned sessions", { exact: true })).toBeVisible();

    // Choosing a session opens it beside the current page.
    await row("Research").click();
    const side = page.getByTestId("workbench-side-panel-attached");
    await expect(side.getByRole("tab", { name: "Research", exact: true })).toBeVisible();

    // Dropping a session on Main opens its page there.
    await open();
    await row("Plan release").dragTo(page.locator('[data-workbench-panel="main"]'));
    await expect(page.locator('[data-workbench-panel-header="main"]')).toContainText("Plan release");
  } finally {
    // Specs run one at a time on a shared server, so the flag must not stay on for the next one.
    expect((await setWidget(request, false)).ok()).toBe(true);
  }
});

test("the Sessions widget virtualizes history and scrolls into the next page", async ({ page, request }) => {
  const response = await request.post(`${uiOrigin}/v1/projects`, {
    data: folderProjectInput({ name: "Scrollable Sessions widget" }),
  });
  expect(response.ok()).toBe(true);
  const project = await response.json();
  for (let index = 0; index < 55; index++) {
    const session = await request.post(`${uiOrigin}/v1/sessions`, {
      data: {
        project_id: project.id,
        title: `History ${index}`,
        prompt: "",
        agent: "pstdio.workbench-fixture.harness.fake",
      },
    });
    expect(session.ok()).toBe(true);
  }
  expect((await setWidget(request, true)).ok()).toBe(true);
  try {
    await page.addInitScript(() => localStorage.setItem("onboarding-complete", "true"));
    await page.goto(`/projects/${project.id}`);
    const trigger = page.locator("[data-status-bar-item='pstdio.session-browser.status-bar-item.sessions']");
    await trigger.click();
    const widget = page.getByRole("dialog", { name: "Sessions", exact: true });
    const row = (index: number) => widget.getByRole("option", { name: `History ${index}`, exact: true });
    await expect(row(54)).toBeInViewport();
    await expect(widget).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(row(54)).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(row(53)).toBeFocused();
    await expect(row(5)).not.toBeAttached();
    await row(54).hover();
    await page.mouse.wheel(0, 2000);
    await expect(row(4)).toBeAttached();
    await page.mouse.wheel(0, 2000);
    await expect(row(0)).toBeInViewport();
    await expect(row(54)).not.toBeAttached();
    await trigger.click();
    await expect(widget).toBeHidden();
    await trigger.click();
    await expect(row(0)).toBeInViewport();
    await expect(widget.getByRole("button", { name: "New session", exact: true })).toBeInViewport();

    // Reopen while the original keyboard target is outside the virtual window.
    await trigger.click();
    await expect(widget).toBeHidden();
    await trigger.click();
    await expect(widget).toBeFocused();
    await expect(row(0)).toBeInViewport();
    await page.keyboard.press("ArrowDown");
    await expect(widget.locator('[role="option"]:focus')).toBeInViewport();
    await expect(row(0)).toBeInViewport();
    await page.keyboard.press("End");
    await expect(row(0)).toBeFocused();
    await page.keyboard.press("Enter");
    const side = page.getByTestId("workbench-side-panel-attached");
    await expect(side.getByRole("tab", { name: "History 0", exact: true })).toBeVisible();
  } finally {
    expect((await setWidget(request, false)).ok()).toBe(true);
  }
});

test("the command palette opens Sessions in the widget when enabled and on the page when disabled", async ({
  page,
  request,
}) => {
  const response = await request.post(`${uiOrigin}/v1/projects`, {
    data: folderProjectInput({ name: "Sessions palette" }),
  });
  expect(response.ok()).toBe(true);
  const project = await response.json();
  const chooseSessions = async () => {
    await page.keyboard.press("Alt+Shift+K");
    const palette = page.getByRole("dialog", { name: "Command palette" });
    await palette.getByRole("textbox").fill("Sessions");
    await palette.getByRole("option", { name: "Sessions", exact: true }).click();
    await expect(palette).toBeHidden();
  };
  expect((await setWidget(request, true)).ok()).toBe(true);
  try {
    await page.addInitScript(() => localStorage.setItem("onboarding-complete", "true"));
    await page.goto(`/projects/${project.id}`);
    await expect(
      page.locator("[data-status-bar-item='pstdio.session-browser.status-bar-item.sessions']"),
    ).toBeVisible();
    const origin = page.url();
    await chooseSessions();
    const widget = page.getByRole("dialog", { name: "Sessions", exact: true });
    await expect(widget).toBeFocused();
    await expect(page).toHaveURL(origin);
    await page.keyboard.press("Escape");
    await expect(widget).toBeHidden();
  } finally {
    expect((await setWidget(request, false)).ok()).toBe(true);
  }
  const sidenav = page.locator('[data-workbench-region="sidenav"]');
  await expect(sidenav.getByRole("option", { name: "Sessions", exact: true })).toBeVisible();
  await chooseSessions();
  await expect(page).toHaveURL(/\/extensions\/pstdio\.session-browser\/conversations\/compose$/);
});
