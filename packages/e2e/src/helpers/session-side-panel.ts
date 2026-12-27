import { type APIRequestContext, expect, type Page } from "@playwright/test";
import { uiOrigin as apiBase } from "../ui-server";
import { folderProjectInput } from "./folder-project";
import { openViewActions, viewAction } from "./view-actions";

export const fakeHarnessId = "pstdio.workbench-fixture.harness.fake";

export const switchSession = async (page: Page, title: string) => {
  await openViewActions(page, "side");
  await viewAction(page, "Switch session", "side").click();
  const picker = page.getByRole("dialog", { name: "Switch session", exact: true });
  const search = picker.getByRole("textbox");
  await expect(search).toBeFocused();
  await search.fill(title);
  await expect(picker.getByRole("option").filter({ hasText: title }).first()).toBeVisible();
  await search.press("Enter");
  await expect(picker).toBeHidden();
};

/**
 * Shows the attached Side Panel. When it has no tab yet, starts a New session from its available
 * tabs, so the panel always ends with a selected tab.
 */
export const showSideSession = async (page: Page) => {
  const show = page.getByRole("button", { name: "Show Side Panel", exact: true });
  const hide = page.getByRole("button", { name: "Hide Side Panel", exact: true });
  await expect(show.or(hide)).toBeVisible();
  if (await show.isVisible()) await show.click();
  const header = page.locator('[data-workbench-panel-header="side"]');
  const selected = header.getByRole("tab", { selected: true });
  const chooser = page.locator('[data-workbench-panel="side"]').getByRole("group", { name: "Available tabs" });
  await expect(selected.or(chooser)).toBeVisible();
  if (await chooser.isVisible()) await chooser.getByRole("button", { name: "New session", exact: true }).click();
  await expect(selected).toBeVisible();
  return header;
};

// Creates a project with two finished fake-harness sessions and shows both, one after the other, in
// a single Side Panel tab. The tab ends on the last session.
export const openSessionsInOneSidePanelTab = async (page: Page, request: APIRequestContext, projectName: string) => {
  const project = await (
    await request.post(`${apiBase}/v1/projects`, {
      data: folderProjectInput({ name: projectName, agents: [fakeHarnessId] }),
    })
  ).json();
  const sessions: { id: string; title: string }[] = [];
  for (const title of ["Session A", "Session B"]) {
    const response = await request.post(`${apiBase}/v1/sessions`, {
      data: { project_id: project.id, title, prompt: title, agent: fakeHarnessId },
    });
    expect(response.ok()).toBe(true);
    sessions.push(await response.json());
  }
  for (const session of sessions) {
    await expect
      .poll(async () => (await (await request.get(`${apiBase}/v1/sessions/${session.id}`)).json()).status)
      .toBe("completed");
  }
  await page.addInitScript((projectId: string) => {
    localStorage.setItem("onboarding-complete", "true");
    localStorage.setItem("dashboard-wb2:selected-project:global", projectId);
    localStorage.setItem(
      `pstdio-dashboard:command-params:recent-harness:${projectId}`,
      JSON.stringify({ harnessId: "pstdio.workbench-fixture.harness.fake" }),
    );
  }, project.id);
  await page.goto(`/projects/${project.id}/`);
  const header = await showSideSession(page);
  const switchTab = async (from: string, to: string) => {
    await header.getByRole("tab", { name: from, exact: true }).click();
    if (to === "New session") {
      await openViewActions(page, "side");
      await viewAction(page, "New session", "side").click();
    } else await switchSession(page, to);
    await expect(header.getByRole("tab", { name: to, exact: true })).toBeVisible();
  };
  await expect(header.getByRole("tab", { name: "New session", exact: true })).toBeVisible();
  await switchTab("New session", "Session A");
  await switchTab("Session A", "Session B");
  return { header, project: project as { id: string }, sessions, switchTab };
};
