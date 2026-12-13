import { folderProjectInput } from "../helpers/folder-project";
import {
  createPlannerTicket,
  executePlannerCommand,
  getPlannerTicketStatuses,
  listPlannerTickets,
} from "../helpers/planner-api";
import { nativePublicTextEditor } from "../helpers/verify-public-text-editor";
import { expect, test } from "../scripts/session-test";
import { uiOrigin as apiBase } from "../ui-server";
import { openSelectedTicketInMain, openTicketInMain } from "./helpers/open-ticket-in-main";

const createProject = async (request: import("@playwright/test").APIRequestContext, folderPath?: string) => {
  const response = await request.post(`${apiBase}/v1/projects`, {
    data: folderProjectInput({ name: "PS-299 Resource Lifecycle" }, folderPath),
  });
  expect(response.ok()).toBe(true);
  return (await response.json()) as { id: string };
};

const waitForPlanner = async (request: import("@playwright/test").APIRequestContext, projectId: string) => {
  await expect
    .poll(
      async () => {
        const response = await request.get(`${apiBase}/v1/projects/${projectId}/extensions/ui`);
        if (!response.ok()) return false;
        const metadata = (await response.json()) as { views?: Array<{ id: string }> };
        return metadata.views?.some((view) => view.id === "pstdio.planner.view.tickets") ?? false;
      },
      { timeout: 30_000 },
    )
    .toBe(true);
};

const prepareDashboard = async (page: import("@playwright/test").Page, projectId: string) => {
  await page.addInitScript((selectedProjectId: string) => {
    localStorage.setItem("onboarding-complete", "true");
    localStorage.setItem("selected-agent", "pstdio.workbench-fixture.harness.fake");
    localStorage.setItem("dashboard-wb2:selected-project:global", selectedProjectId);
  }, projectId);
};

test("returns to a resource's parent after deleting the open resource", async ({ page, request }) => {
  const project = await createProject(request);
  await waitForPlanner(request, project.id);
  const statuses = await getPlannerTicketStatuses(request, apiBase, project.id);
  const statusId = (statuses.find((status) => status.isDefault) ?? statuses[0])?.id;
  expect(statusId).toBeTruthy();
  const ticket = await createPlannerTicket(request, apiBase, project.id, {
    content: "Delete open resource",
    statusId,
  });

  await prepareDashboard(page, project.id);
  await page.goto(`/projects/${project.id}/extensions/pstdio.planner/tickets`);
  const ticketCard = page.getByTestId("renderer-card").filter({ hasText: "Delete open resource" }).first();
  await expect(ticketCard).toBeVisible();
  await openTicketInMain(page, ticketCard.getByText("Delete open resource", { exact: true }));
  await expect(nativePublicTextEditor(page)).toContainText("Delete open resource");

  await page.locator("[data-workbench-breadcrumb-resource-actions]").click();
  const deleteResponse = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      new URL(response.url()).pathname.endsWith("/extensions/commands/pstdio.planner.command.delete-ticket/execute"),
  );
  await page.getByRole("menuitem", { name: "Delete", exact: true }).click();
  // Removing a resource asks for confirmation before the optimistic delete.
  await page
    .getByRole("dialog", { name: /^Delete ticket: .*Delete open resource\?$/ })
    .getByRole("button", { name: "Delete ticket", exact: true })
    .click();
  expect((await deleteResponse).ok()).toBe(true);

  await expect(page.getByRole("button", { name: "Create row", exact: true })).toBeVisible();
  await expect(page.locator("[data-workbench-breadcrumb-resource-actions]")).toHaveAccessibleName("Page actions");
  expect(new URL(page.url()).pathname).toBe(`/projects/${project.id}/extensions/pstdio.planner/tickets`);
  await expect(page.getByText("Delete open resource", { exact: true }).filter({ visible: true })).toHaveCount(0);
  await expect
    .poll(async () => (await listPlannerTickets(request, apiBase, project.id)).map((item) => item.id))
    .not.toContain(ticket.id);
});

test("remote deletion closes a clean dashboard while keeping another dashboard's pending draft", async ({
  page,
  browser,
  request,
}) => {
  const project = await createProject(request);
  await waitForPlanner(request, project.id);
  const ticket = await createPlannerTicket(request, apiBase, project.id, { content: "Shared resource draft" });
  const otherContext = await browser.newContext();
  const other = await otherContext.newPage();
  const held: import("@playwright/test").Route[] = [];
  try {
    for (const dashboard of [page, other]) {
      await prepareDashboard(dashboard, project.id);
      await dashboard.goto(`${apiBase}/projects/${project.id}/extensions/pstdio.planner/tickets`);
      await dashboard.getByTestId("renderer-card").filter({ hasText: ticket.title }).first().click();
      const side = dashboard.locator('[data-workbench-panel="side"]');
      await expect(side.getByTestId("content-editable")).toContainText(ticket.title);
      await openSelectedTicketInMain(dashboard);
      await expect(nativePublicTextEditor(dashboard)).toContainText(ticket.title);
    }
    await page.route("**/text-editing/request", async (route) => {
      if (route.request().postDataJSON()?.request?.operation === "submit") {
        held.push(route);
        return;
      }
      await route.continue();
    });
    const editor = nativePublicTextEditor(page);
    await editor.click();
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.insertText(" Keep this unsaved draft.");
    await expect.poll(() => held.length).toBe(1);
    await executePlannerCommand(request, apiBase, project.id, "delete-ticket", { id: ticket.id });
    await expect(other.getByRole("button", { name: "Create row", exact: true })).toBeVisible();
    await expect(editor).toContainText("Keep this unsaved draft.");
    await expect(page.getByText("This resource was removed.", { exact: false })).toBeVisible();
    const saveResponse = page.waitForResponse((response) => response.request() === held[0].request());
    await held[0].continue();
    expect(await (await saveResponse).json()).toMatchObject({
      ok: false,
      error: { code: expect.stringMatching(/^source_(retired|unavailable)$/) },
    });
    held.length = 0;
    expect((await listPlannerTickets(request, apiBase, project.id)).map((item) => item.id)).not.toContain(ticket.id);
    await expect(editor).toContainText("Keep this unsaved draft.");
    await page.getByRole("navigation", { name: "breadcrumb" }).getByText("Tickets", { exact: true }).click();
    await expect(page.getByRole("button", { name: "Create row", exact: true })).toBeVisible();
    await expect(editor).toHaveCount(0);
  } finally {
    await Promise.all(held.map((route) => route.abort().catch(() => undefined)));
    await otherContext.close();
  }
});

test("a removed note's pending draft stays recoverable until its page is explicitly left", async ({
  page,
  request,
}) => {
  const project = await createProject(request);
  await waitForPlanner(request, project.id);
  const noteCommand = async (command: string, params: Record<string, string>) => {
    const response = await request.post(
      `${apiBase}/v1/projects/${project.id}/extensions/commands/pstdio.notes.command.notes.${command}/execute`,
      { data: { params, source: "api" } },
    );
    expect(response.ok()).toBe(true);
    const body = await response.json();
    expect(body.outcome.status).toBe("success");
    return body.outcome.value as { id: string; title: string };
  };
  const note = await noteCommand("create", { title: "Recover before closing" });
  await prepareDashboard(page, project.id);
  await page.goto(`${apiBase}/projects/${project.id}/extensions/pstdio.planner/tickets`);
  const sidenav = page.locator('[data-workbench-region="sidenav"]');
  await sidenav.getByRole("option", { name: "Notes", exact: true }).click();
  const [opened] = await Promise.all([
    page.waitForResponse((response) => {
      const request = response.request();
      return (
        response.url() === `${apiBase}/v1/projects/${project.id}/text-editing/open` &&
        request.method() === "POST" &&
        request.postDataJSON()?.scope?.target?.resource?.id === note.id
      );
    }),
    sidenav.getByRole("option", { name: note.title, exact: true }).click(),
  ]);
  expect(opened.ok()).toBe(true);
  // Notes open as single-resource pages; the breadcrumb names the open note.
  const breadcrumb = page.getByRole("navigation", { name: "breadcrumb" });
  await expect(breadcrumb.getByText(note.title, { exact: true })).toBeVisible();
  // The note body loads after the page's Activity composer, so select the body editor itself.
  const editor = nativePublicTextEditor(page);
  await expect(editor).toBeVisible();
  const held: import("@playwright/test").Route[] = [];
  await page.route("**/text-editing/request", async (route) => {
    if (route.request().postDataJSON()?.request?.operation === "submit") {
      held.push(route);
      return;
    }
    await route.continue();
  });
  try {
    await editor.fill("Recover this removed note.");
    await expect.poll(() => held.length).toBe(1);
    // After removal the note's tab query answers without a title; the page must keep the title it showed.
    const tabRefresh = page.waitForResponse(async (response) => {
      if (!response.url().includes("/pstdio.notes.page.note.%24main.tab.query/") || !response.ok()) return false;
      const body = await response.json().catch(() => undefined);
      return body?.outcome?.status === "success" && JSON.stringify(body.outcome.value) === "{}";
    });
    await noteCommand("delete", { noteId: note.id });
    await expect(page.getByText("This resource was removed.", { exact: false })).toBeVisible();
    const saveResponse = page.waitForResponse((response) => response.request() === held[0].request());
    await held[0].continue();
    // The text source refuses the save because the note is gone; Notes reports a missing note as read-only.
    expect(await (await saveResponse).json()).toMatchObject({
      ok: false,
      error: { code: expect.stringMatching(/^source_(retired|unavailable|read_only)$/) },
    });
    held.length = 0;
    await expect(editor).toContainText("Recover this removed note.");
    await tabRefresh;
    await expect(breadcrumb.getByText(note.title, { exact: true })).toBeVisible();
    await breadcrumb.getByText("Notes", { exact: true }).click();
    await expect(breadcrumb.getByText(note.title, { exact: true })).toHaveCount(0);
    await expect(editor).toHaveCount(0);
  } finally {
    await Promise.all(held.map((route) => route.abort().catch(() => undefined)));
  }
});
