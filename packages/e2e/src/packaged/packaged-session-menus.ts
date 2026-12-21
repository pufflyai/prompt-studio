import { expect, type Locator, type Page } from "@playwright/test";
import { serializePageUrl } from "@pstdio/sdk/extensions";
import { workspacePages } from "../helpers/installed-workspaces";
import { isSessionChatAction } from "../helpers/session-chat-actions";
import { verifyExtensionModeSessionRestore, verifyModePanelState } from "./packaged-mode-panel-state";
import { navigatePackagedPage } from "./packaged-page-navigation";
import { verifyPageSessionTab } from "./packaged-page-session-tab";
import { verifyClosedSidePreference, verifyGlobalBottomState } from "./packaged-related-resource-preferences";
import { createPackagedSessionWorkspace } from "./packaged-session-workspace";
import { verifySharedPageTab } from "./packaged-shared-page-tab";
import { verifyRetainedTerminalDrop } from "./packaged-tab-drop-pinning";

const createSessionFixture = async (baseUrl: string, projectId: string, authorization: Record<string, string>) => {
  const workspace = await createPackagedSessionWorkspace(baseUrl, projectId, authorization);
  const response = await fetch(`${baseUrl}/v1/sessions`, {
    method: "POST",
    headers: { ...authorization, "content-type": "application/json" },
    body: JSON.stringify({
      project_id: projectId,
      workspace_id: workspace.id,
      title: "Packaged session actions",
      prompt: "",
      agent: "pstdio.workbench-fixture.harness.fake",
    }),
  });
  expect(response.status).toBe(201);
  const session = (await response.json()) as { id: string };
  return { workspace, session };
};

const verifyFloatingLauncher = async (page: Page) => {
  const floatSide = page.getByRole("button", { name: "Float Side Panel", exact: true });
  if (await floatSide.isVisible()) await floatSide.click();
  else await page.getByRole("button", { name: "Open Side Panel", exact: true }).click();
  const floating = page.getByRole("dialog", { name: "Side Panel" });
  const launcher = page.getByRole("button", { name: "Open Side Panel", exact: true, includeHidden: true });
  await expect(launcher).toBeHidden();
  await floating.getByRole("button", { name: "Close Side Panel" }).click();
  await expect(launcher).toBeVisible();
  await launcher.focus();
  await page.keyboard.press("Enter");
  await expect(floating).toBeVisible();
  await expect(launcher).toBeHidden();
  await floating.getByRole("button", { name: "Reattach Side Panel" }).click();
};

const verifyListActions = async (page: Page, row: Locator) => {
  await row.focus();
  await page.keyboard.press("Shift+F10");
  await expect(page.getByRole("menu")).toHaveCount(1);
  for (const name of ["Rename session", "Archive session", "Delete session"]) {
    await expect(page.getByRole("menuitem", { name, exact: true })).toBeVisible();
  }
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Close Sessions", exact: true }).click();
};

const openExistingSessionInMain = async (page: Page, row: Locator, sessionId: string) => {
  await row.click();
  await expect(page).toHaveURL(new RegExp(sessionId));
  const selected = page.locator('[data-workbench-panel-header="side"]').getByRole("tab", {
    name: /Packaged session actions/,
  });
  await expect(selected).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: "breadcrumb" })).toContainText("Packaged session actions");
};
const startNewSessionInViewer = async (page: Page, preview: Locator, workspaceName: string) => {
  const workspaceUrl = page.url();
  const main = page.locator('[data-workbench-panel="main"]');
  await preview.focus();
  await page.keyboard.press("ControlOrMeta+Alt+s");
  await expect(page).toHaveURL(/\/extensions\/pstdio\.session-browser\/conversations\/new\?resource=/);
  await expect(page.getByRole("navigation", { name: "breadcrumb" })).toContainText("New session");
  await expect(main.locator('[data-workbench-tab-tray="main"]')).toHaveCount(0);
  await expect(main.getByRole("button", { name: "Select workspace", exact: true })).toHaveText(workspaceName);
  await page.goBack();
  await expect(page).toHaveURL(workspaceUrl);
  await expect(preview).toBeVisible();
  await preview.focus();
  await page.keyboard.press("Shift+F10");
  await expect(page.getByRole("menu")).toBeVisible();
  await page.getByRole("menuitem", { name: "New session", exact: true }).click();
};

const setTerminalNavigationState = async (page: Page, terminalInput: Locator) => {
  const terminalRows = page.locator(".xterm:visible .xterm-rows");
  await expect(terminalRows).toContainText(/\S/);
  await terminalInput.pressSequentially(
    'export PSTDIO_NAVIGATION_STATE=retained && printf "__before_%s__\\n" "$PSTDIO_NAVIGATION_STATE"',
  );
  await terminalInput.press("Enter");
  await expect(terminalRows).toContainText("__before_retained__");
};

export const verifyPackagedSessionMenus = async (
  page: Page,
  baseUrl: string,
  projectId: string,
  authorization: Record<string, string>,
) => {
  const { workspace, session } = await createSessionFixture(baseUrl, projectId, authorization);
  const hideBottom = page.getByRole("button", { name: "Hide Bottom Panel", exact: true });
  if (await hideBottom.isVisible()) await hideBottom.click();
  const workspaceUrl = serializePageUrl({
    projectId,
    page: { id: "workspace", ref: workspacePages.workspace, path: "workspace" },
    resource: { type: "workspace", id: workspace.id, extensionId: "pstdio", projectId },
  });
  await page.goto(new URL(workspaceUrl, baseUrl).href);
  const preview = page
    .locator('[data-workbench-panel-header="side"]')
    .getByRole("tab", { name: /Packaged session actions/ });
  await expect(preview).toBeVisible();
  await preview.focus();
  await page.keyboard.press("Shift+F10");
  await expect(page.getByRole("menuitem", { name: "Pin tab", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  expect(new URL(page.url()).pathname).toBe(new URL(workspaceUrl, baseUrl).pathname);
  const listUrl = new URL(workspaceUrl, baseUrl);
  listUrl.pathname = `/projects/${projectId}/extensions/pstdio.workspaces/workspaces`;
  listUrl.search = "";
  const leaveWorkspace = () => navigatePackagedPage(page, listUrl.href);
  const reopenWorkspace = () => page.goBack();
  await leaveWorkspace();
  await expect(preview).toBeHidden();
  await expect(page.locator('[data-workbench-panel="side"]:visible')).toHaveCount(0);
  await expect(page.locator('[data-workbench-panel="secondary"]:visible')).toHaveCount(0);
  await reopenWorkspace();
  await expect(preview).toBeVisible();
  await preview.focus();
  await page.keyboard.press("Shift+F10");
  await page.getByRole("menuitem", { name: "Close tab", exact: true }).click();
  await expect(page.locator('[data-workbench-panel="side"]:visible')).toHaveCount(0);
  await leaveWorkspace();
  await reopenWorkspace();
  await verifyClosedSidePreference(page, preview, leaveWorkspace, reopenWorkspace);
  await startNewSessionInViewer(page, preview, workspace.workspace_shorthand);
  const sideTabs = page.locator('[data-workbench-panel-header="side"]').getByRole("tab");
  await expect(sideTabs.filter({ hasText: "New session" })).toBeVisible();
  const sidePanel = page.locator('[data-workbench-panel="side"]').filter({ visible: true });
  const editor = sidePanel.getByTestId("content-editable").filter({ visible: true });
  await editor.fill("Packaged created session");
  await expect(sidePanel.getByRole("button", { name: "Send message", exact: true })).toBeEnabled();
  const created = page.waitForResponse((response) => isSessionChatAction(response.request(), "submit"));
  await editor.press("Enter");
  const createdResponse = await created;
  expect(createdResponse.ok()).toBe(true);
  expect((await createdResponse.json()).outcome.ok).toBe(true);
  await expect(sideTabs.filter({ hasText: "Packaged created session" })).toHaveAttribute("aria-selected", "true");
  expect(new URL(page.url()).pathname).toBe(new URL(workspaceUrl, baseUrl).pathname);
  await expect(sideTabs.first()).toContainText("Packaged created session");
  await expect(sideTabs.filter({ hasText: "Packaged session actions" })).toHaveCount(0);
  const createdTab = sideTabs.filter({ hasText: "Packaged created session" });
  await createdTab.focus();
  await page.keyboard.press("Shift+F10");
  await page.getByRole("menuitem", { name: "Pin tab", exact: true }).click();
  await expect(page.getByRole("menu")).toHaveCount(0);
  await verifyPageSessionTab(page, createdTab);
  await verifySharedPageTab(page, createdTab, leaveWorkspace);
  const refresh = await fetch(`${baseUrl}/v1/sessions/${session.id}/title`, {
    method: "PATCH",
    headers: { ...authorization, "content-type": "application/json" },
    body: JSON.stringify({ title: "Packaged session actions" }),
  });
  expect(refresh.ok).toBe(true);
  await leaveWorkspace();
  await page.getByRole("button", { name: "Hide Side Panel", exact: true }).click();
  await reopenWorkspace();
  await expect(preview).toHaveCount(0);
  await expect(createdTab).toHaveAttribute("aria-selected", "true");
  await leaveWorkspace();
  await reopenWorkspace();
  await expect(preview).toHaveCount(0);
  await expect(createdTab).toHaveAttribute("aria-selected", "true");
  await leaveWorkspace();
  await expect(preview).toBeHidden();
  await expect(page.locator('[data-workbench-panel="side"]:visible')).toHaveCount(0);
  await page.getByRole("button", { name: "Show Side Panel", exact: true }).click();
  await expect(createdTab).toBeVisible();
  await reopenWorkspace();
  const bottomHeader = page.locator('[data-workbench-panel-header="secondary"]');
  await expect(page.locator('[data-workbench-panel="secondary"]:visible')).toHaveCount(0);
  await page.getByRole("button", { name: "Show Bottom Panel", exact: true }).click();
  const terminalConnection = page.waitForEvent(
    "websocket",
    (socket) => new URL(socket.url()).pathname === "/v1/terminal",
  );
  await bottomHeader.getByRole("button", { name: "Add panel", exact: true }).click();
  await page.getByRole("menuitem", { name: "Open terminal", exact: true }).click();
  const terminalSocket = await terminalConnection;
  const terminalWidgetId = await bottomHeader
    .locator('[data-workbench-tab]:has([role="tab"][aria-selected="true"])')
    .getAttribute("data-workbench-tab");
  expect(terminalWidgetId).toBeTruthy();
  const terminalTab = page.locator(`[data-workbench-tab=${JSON.stringify(terminalWidgetId)}]`).getByRole("tab");
  const terminalInput = page.getByRole("textbox", { name: "Terminal input" }).filter({ visible: true });
  await setTerminalNavigationState(page, terminalInput);
  await leaveWorkspace();
  await expect(terminalTab).toBeVisible();
  await expect(bottomHeader.getByRole("tab")).toHaveCount(1);
  await verifyGlobalBottomState(page, terminalTab, reopenWorkspace, leaveWorkspace);
  await verifyModePanelState(page, terminalTab);
  await verifyRetainedTerminalDrop(page, terminalTab, new URL(workspaceUrl, baseUrl).href);
  await terminalInput.pressSequentially('printf "__navigation_%s__\\n" "$PSTDIO_NAVIGATION_STATE"');
  await terminalInput.press("Enter");
  await expect(page.locator(".xterm:visible .xterm-rows")).toContainText("__navigation_retained__");
  const terminalClosed = terminalSocket.waitForEvent("close");
  await terminalTab.focus();
  await page.keyboard.press("Shift+F10");
  await page.getByRole("menuitem", { name: "Close tab", exact: true }).click();
  await terminalClosed;
  await expect(page.locator('[data-workbench-panel="secondary"]:visible')).toHaveCount(0);
  await page.getByRole("button", { name: "Show Bottom Panel", exact: true }).click();
  await reopenWorkspace();
  await expect(page.getByRole("button", { name: "Hide Bottom Panel", exact: true })).toBeVisible();
  await page.goto(`${baseUrl}/projects/${projectId}/sessions`);
  await page.getByRole("option", { name: "Sessions", exact: true }).click();
  const row = page.locator('[data-workbench-panel="side"]').getByRole("option", {
    name: "Packaged session actions",
    exact: true,
  });
  await verifyListActions(page, row);
  await verifyFloatingLauncher(page);
  await page
    .locator('[data-workbench-panel-header="side"]')
    .getByRole("tab", { selected: true })
    .click({ button: "right" });
  await page.getByRole("menuitem", { name: "Switch session", exact: true }).click();
  const picker = page.getByRole("dialog", { name: "Switch session", exact: true });
  await picker.getByRole("textbox").fill("Packaged session actions");
  await expect(picker.getByRole("img", { name: "Session status: pending" })).toBeVisible();
  const options = picker.getByRole("option");
  await expect(options).toHaveText(["Packaged session actions"]);
  for (const title of ["Packaged session actions updated", "Packaged session actions"]) {
    const updated = await fetch(`${baseUrl}/v1/sessions/${session.id}/title`, {
      method: "PATCH",
      headers: { ...authorization, "content-type": "application/json" },
      body: JSON.stringify({ title }),
    });
    expect(updated.ok).toBe(true);
    await expect(options).toHaveText([title]);
    await expect(picker.getByRole("textbox")).toHaveValue("Packaged session actions");
  }
  await picker.getByRole("textbox").press("Enter");
  await expect(
    page.locator('[data-workbench-panel-header="side"]').getByRole("tab", {
      name: /Packaged session actions/,
    }),
  ).toBeVisible();
  await page
    .locator('[data-workbench-panel-header="side"]')
    .getByRole("tab", { name: /Packaged session actions/ })
    .click({ button: "right" });
  await expect(page.getByRole("group", { name: "Session", exact: true })).toBeVisible();
  await expect(page.getByRole("group", { name: "Sessions", exact: true })).toBeVisible();
  await expect(page.getByRole("group", { name: "Tab", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("option", { name: "Sessions", exact: true }).click();
  await openExistingSessionInMain(page, row, session.id);
  await page.locator("[data-workbench-breadcrumb-resource-actions]").click();
  await page
    .locator('[role="menu"][data-state="open"]')
    .getByRole("menuitem", { name: "Rename session", exact: true })
    .click();
  await page.getByRole("textbox", { name: "Session name" }).fill("Packaged renamed session");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(row).toBeHidden();
  await expect(page.getByRole("navigation", { name: "breadcrumb" })).toContainText("Packaged renamed session");
  await page.locator("[data-workbench-breadcrumb-resource-actions]").click();
  await page
    .locator('[role="menu"][data-state="open"]')
    .getByRole("menuitem", { name: "Delete session", exact: true })
    .click();
  await page.getByRole("button", { name: "Delete session", exact: true }).click();
  await expect(page).toHaveURL(
    new RegExp(`/projects/${projectId}/extensions/pstdio.session-browser/conversations/compose$`),
  );
  const deleted = await fetch(`${baseUrl}/v1/sessions/${session.id}`, { headers: authorization });
  expect(deleted.status).toBe(404);
  await verifyExtensionModeSessionRestore(page, projectId);
};
