import { defaultPageResourceCodec } from "@pstdio/sdk/extensions";
import { isSessionList, openSessionList, sessionListPath, sessionRow } from "../helpers/session-list";
import { openViewActions, viewAction } from "../helpers/view-actions";
import { type APIRequestContext, expect, type Page, test } from "../scripts/session-test";
import {
  createResourceActionsProject,
  openSessionSidePanel,
  prepareResourceActionsDashboard,
} from "./helpers/resource-actions";

const createSession = async (request: APIRequestContext, projectId: string, title: string) => {
  const response = await request.post("/v1/sessions", {
    data: { project_id: projectId, title, prompt: "", agent: "pstdio.workbench-fixture.harness.fake" },
  });
  expect(response.status()).toBe(201);
  return (await response.json()) as { id: string; title: string };
};
const menuItem = (page: Page, name: string) =>
  page.locator("[role=menu][data-state=open]").getByRole("menuitem", { name, exact: true });
const contentMenu = async (page: Page) => page.locator("[data-view-location]:visible").click();
const commandRoute = (name: string) => `**/extensions/commands/pstdio.session-browser.command.${name}/execute`;
const rejectCommand = (page: Page, name: string, sessionId: string, message: string) =>
  page.route(commandRoute(name), async (route) => {
    const body = route.request().postDataJSON();
    expect(body.params.sessionId).toBe(sessionId);
    await route.fulfill({
      json: {
        commandId: `pstdio.session-browser.command.${name}`,
        extensionId: "pstdio.session-browser",
        outcome: { ok: false, status: "rejected", code: "unavailable", reason: message, notices: [] },
      },
    });
  });

test("drafts omit management actions and workspace session rows explain guarded deletion", async ({
  page,
  request,
}) => {
  const project = await createResourceActionsProject(request);
  await prepareResourceActionsDashboard(page, project.id);
  await page.goto(`/projects/${project.id}/sessions`);
  await contentMenu(page);
  await expect(menuItem(page, "Copy session ID")).toHaveCount(0);
  await expect(menuItem(page, "Copy session nickname")).toHaveCount(0);
  await expect(menuItem(page, "Rename session")).toHaveCount(0);
  await expect(menuItem(page, "Delete session")).toHaveCount(0);
  await page.keyboard.press("Escape");
  const session = await createSession(request, project.id, "Waiting for input");
  await request.patch(`/v1/sessions/${session.id}/status`, { data: { status: "awaiting_input" } });
  await openSessionList(page);
  await sessionRow(page, session.title).focus();
  await page.keyboard.press("ContextMenu");
  await expect(
    page.locator("[role=menu][data-state=open]").getByRole("menuitem", { name: /^Delete session/ }),
  ).toHaveAttribute("data-disabled");
  await expect(page.getByLabel("Stop active or queued work before deleting.", { exact: true })).toBeFocused();
  await expect(page.getByText("Stop active or queued work before deleting.", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  const [workspace] = (await (await request.get(`/v1/projects/${project.id}/workspaces`)).json()).items;
  const resource = `pstdio://extension-resource/workspace/${workspace.id}`;
  await page.goto(
    `/projects/${project.id}/extensions/pstdio.workspaces/workspace?resource=${encodeURIComponent(resource)}`,
  );
  // The workspace page lists its sessions with its other related resources.
  await page.getByRole("tab", { name: "Related resources", exact: true }).click();
  const workspaceSession = page
    .locator('[data-workbench-panel="main"]')
    .getByRole("option")
    .filter({ has: page.getByText(session.title) });
  await workspaceSession.click({ button: "right" });
  await expect(menuItem(page, "Rename session")).toBeVisible();
  await expect(menuItem(page, "Archive session")).toBeVisible();
  await expect(
    page.locator("[role=menu][data-state=open]").getByRole("menuitem", { name: /^Delete session/ }),
  ).toHaveAttribute("data-disabled");
  await menuItem(page, "Archive session").click();
  await expect(page.getByRole("dialog")).toContainText("will continue");
  await page.getByRole("button", { name: "Archive session", exact: true }).click();
  await expect(workspaceSession).toBeHidden();
  // The row is hidden optimistically before the archive command completes.
  await expect
    .poll(async () => (await request.get(`/v1/sessions/${session.id}`)).json())
    .toMatchObject({
      archived: true,
      status: "awaiting_input",
    });
  await expect(page).toHaveURL(new RegExp(workspace.id));
});

test("copying a failed session reference uses the invoking row and keeps the list open", async ({
  page,
  request,
  context,
  browserName,
}) => {
  const project = await createResourceActionsProject(request);
  const open = await createSession(request, project.id, "Open conversation");
  const failed = await createSession(request, project.id, "Failed conversation");
  const failedStatus = await request.patch(`/v1/sessions/${failed.id}/status`, { data: { status: "failed" } });
  expect(failedStatus.ok()).toBe(true);
  expect(await failedStatus.json()).toMatchObject({ id: failed.id, status: "failed" });
  if (browserName === "chromium") await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await prepareResourceActionsDashboard(page, project.id);
  await page.goto(sessionListPath(project.id));
  await sessionRow(page, failed.title).click({ button: "right" });
  await menuItem(page, "Copy session ID").click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(failed.id);
  await expect(page).toHaveURL(isSessionList);
  await sessionRow(page, failed.title).focus();
  await page.keyboard.press("Shift+F10");
  await menuItem(page, "Copy link").click();
  await expect
    .poll(async () => {
      const copied = await page.evaluate(() => navigator.clipboard.readText());
      const url = URL.parse(copied);
      return url && defaultPageResourceCodec.fromUri(url.searchParams.get("resource") ?? "")?.id;
    })
    .toBe(failed.id);
  await expect(page).toHaveURL(isSessionList);
  await sessionRow(page, open.title).click();
  await expect(page).toHaveURL(new RegExp(open.id));
  await openViewActions(page);
  await viewAction(page, "Copy session ID").click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(open.id);
});

test("a saved session tab shows the same nickname its menu copies", async ({ page, request, context, browserName }) => {
  const project = await createResourceActionsProject(request);
  const session = await createSession(request, project.id, "Saved conversation");
  if (browserName === "chromium") await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await prepareResourceActionsDashboard(page, project.id);
  await page.goto(sessionListPath(project.id));
  await openSessionSidePanel(page, session.title);
  const tab = page
    .locator('[data-workbench-panel-header="side"]')
    .getByRole("tab", { name: session.title, exact: true });
  await openViewActions(page, "side");
  await expect(viewAction(page, "Copy session ID", "side")).toBeVisible();
  await viewAction(page, "Copy session nickname", "side").click();
  const readClipboard = () => page.evaluate(() => navigator.clipboard.readText());
  await expect.poll(readClipboard).toMatch(/^[a-z]+-[a-z]+$/);
  const nickname = await readClipboard();
  await page.mouse.move(0, 0);
  await tab.hover();
  await expect(page.getByRole("tooltip").getByText(nickname, { exact: true })).toBeVisible();
});

test("shared session actions rename a row without leaving the list", async ({
  page,
  request,
  context,
  browserName,
}) => {
  if (browserName === "chromium") await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const project = await createResourceActionsProject(request);
  const a = await createSession(request, project.id, "Open conversation");
  const b = await createSession(request, project.id, "Other conversation");
  await prepareResourceActionsDashboard(page, project.id);
  await page.goto(sessionListPath(project.id));
  await sessionRow(page, a.title).click();
  await contentMenu(page);
  for (const name of ["Rename session", "Archive session", "Delete session", "Copy link"])
    await expect(viewAction(page, name)).toBeVisible();
  await page.keyboard.press("Escape");
  await openSessionList(page);
  await sessionRow(page, "Other conversation").focus();
  await page.keyboard.press("Shift+F10");
  await menuItem(page, "Rename session").click();
  const input = page.getByRole("textbox", { name: "Session name" });
  await expect(input).toHaveValue("Other conversation");
  await input.fill("  ");
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
  await input.fill("  Renamed conversation  ");
  await rejectCommand(page, "rename", b.id, "Save unavailable. Try again.");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(sessionRow(page, "Other conversation")).toBeVisible();
  const recovery = page.locator('[data-status-bar-item="workbench.system-activity"]');
  await recovery.click();
  await expect(page.getByRole("alert")).toContainText("Save unavailable");
  await page.getByRole("button", { name: "Review change", exact: true }).click();
  const recoveryDetails = page.getByRole("dialog", { name: "Recover changes" });
  await recoveryDetails.getByRole("button", { name: "Copy draft", exact: true }).click();
  const readClipboard = () => page.evaluate(() => navigator.clipboard.readText());
  await expect.poll(readClipboard).toBe("  Renamed conversation  ");
  await recoveryDetails.getByRole("button", { name: "Close Recover changes" }).click();
  await expect(recoveryDetails).toBeHidden();
  await page.unroute(commandRoute("rename"));
  await sessionRow(page, "Other conversation").click({ button: "right" });
  await menuItem(page, "Rename session").click();
  await input.fill(await readClipboard());
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(sessionRow(page, "Renamed conversation")).toBeVisible();
  await expect(page).toHaveURL(isSessionList);
  await sessionRow(page, "Renamed conversation").click();
  await expect(page.getByRole("navigation", { name: "breadcrumb" })).toContainText("Renamed conversation");
  await openSessionList(page);
  await page.reload();
  await expect(sessionRow(page, "Renamed conversation")).toBeVisible();
});

test("archive keeps saved data, returns to the list, and rolls back failed saves", async ({ page, request }) => {
  const project = await createResourceActionsProject(request);
  const a = await createSession(request, project.id, "Keep open");
  const b = await createSession(request, project.id, "Archive this");
  await prepareResourceActionsDashboard(page, project.id);
  await page.goto(sessionListPath(project.id));
  await sessionRow(page, b.title).click({ button: "right" });
  await menuItem(page, "Archive session").click();
  await expect(page.getByRole("dialog")).toContainText("saved conversation is kept");
  await page.keyboard.press("Escape");
  await expect(sessionRow(page, b.title)).toBeVisible();
  await sessionRow(page, b.title).click({ button: "right" });
  await menuItem(page, "Archive session").click();
  await rejectCommand(page, "archive", b.id, "Archive unavailable. Try again.");
  await page.getByRole("button", { name: "Archive session", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Archive unavailable");
  // The open dialog hides the page from assistive technology, not from view.
  await expect(
    page
      .locator('[data-workbench-region="main"]')
      .getByRole("option", { name: b.title, exact: true, includeHidden: true }),
  ).toBeVisible();
  await page.unroute(commandRoute("archive"));
  await page.getByRole("button", { name: "Archive session", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(sessionRow(page, b.title)).toBeHidden();
  await expect(page).toHaveURL(isSessionList);
  expect(await (await request.get(`/v1/sessions/${b.id}`)).json()).toMatchObject({ archived: true });
  await sessionRow(page, a.title).click();
  await expect(page).toHaveURL(new RegExp(a.id));
  await openViewActions(page);
  await viewAction(page, "Archive session").click();
  await page.getByRole("button", { name: "Archive session", exact: true }).click();
  await expect(page).toHaveURL(isSessionList);
  await expect(page.getByText("No sessions yet", { exact: true })).toBeVisible();
});

test("delete confirms, keeps a failed session usable, closes only its views, and survives reload", async ({
  page,
  request,
}) => {
  const project = await createResourceActionsProject(request);
  const a = await createSession(request, project.id, "Keep panel");
  const b = await createSession(request, project.id, "Delete this");
  await prepareResourceActionsDashboard(page, project.id);
  await page.goto(sessionListPath(project.id));
  await openSessionSidePanel(page, a.title);
  const kept = page.locator('[data-workbench-panel-header="side"]').getByRole("tab", { name: /Keep panel/ });
  await expect(kept).toBeVisible();
  await sessionRow(page, b.title).click();
  await expect(kept).toBeVisible();
  await openViewActions(page);
  await viewAction(page, "Delete session").click();
  await expect(page.getByRole("dialog")).toContainText("Delete this");
  await expect(page.getByRole("dialog")).toContainText("external agent history are kept");
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(new RegExp(b.id));
  await openViewActions(page);
  await viewAction(page, "Delete session").click();
  await rejectCommand(page, "delete", b.id, "Delete unavailable. Try again.");
  await page.getByRole("button", { name: "Delete session", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Delete unavailable");
  await expect(page).toHaveURL(new RegExp(b.id));
  await page.unroute(commandRoute("delete"));
  await page.getByRole("button", { name: "Delete session", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(sessionRow(page, b.title)).toBeHidden();
  await expect(page).toHaveURL(isSessionList);
  await expect(kept).toBeVisible();
  expect((await request.get(`/v1/sessions/${b.id}`)).status()).toBe(404);
  await page.reload();
  await expect(sessionRow(page, a.title)).toBeVisible();
  await expect(sessionRow(page, b.title)).toBeHidden();
});
