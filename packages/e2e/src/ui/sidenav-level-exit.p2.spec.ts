import { folderProjectInput } from "../helpers/folder-project";
import { createPlannerTicket } from "../helpers/planner-api";
import { expect, test } from "../scripts/session-test";
import { uiOrigin } from "../ui-server";

test("the Sessions widget keeps project navigation, Main and its history independent", async ({ page, request }) => {
  const response = await request.post(`${uiOrigin}/v1/projects`, {
    data: folderProjectInput({ name: "Level exit" }),
  });
  expect(response.ok()).toBe(true);
  const project = await response.json();
  await createPlannerTicket(request, uiOrigin, project.id, { content: "Level exit ticket" });
  const sessionResponse = await request.post(`${uiOrigin}/v1/sessions`, {
    data: {
      project_id: project.id,
      title: "Exit session",
      prompt: "Exit session",
      agent: "pstdio.workbench-fixture.harness.fake",
    },
  });
  expect(sessionResponse.ok()).toBe(true);
  await page.addInitScript((projectId: string) => {
    localStorage.setItem("onboarding-complete", "true");
    localStorage.setItem("dashboard-wb2:selected-project:global", projectId);
    localStorage.setItem("selected-agent", "pstdio.workbench-fixture.harness.fake");
  }, project.id);
  await page.goto(`/projects/${project.id}`);

  const sidenav = page.locator('[data-workbench-region="sidenav"]');
  const row = (name: string) => sidenav.getByRole("option", { name, exact: true });
  const side = page.locator('[data-workbench-panel="side"]');
  const tab = side.getByRole("tab", { name: "Sessions", exact: true });
  const session = side.getByRole("option", { name: "Exit session", exact: true });

  await row("Tickets").click();
  await expect(page).toHaveURL(/\/tickets$/);

  await row("Sessions").click();
  await expect(page).toHaveURL(/\/tickets$/);
  await expect(tab).toHaveAttribute("aria-selected", "true");
  await expect(row("Tickets")).toBeVisible();
  await expect(row("Exit session")).toHaveCount(0);
  await session.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/extensions\/pstdio\.session-browser\/conversation\?resource=/);
  const conversationUrl = page.url();

  await side.getByRole("button", { name: "Close Sessions", exact: true }).click();
  await expect(tab).toBeHidden();
  await expect(page).toHaveURL(conversationUrl);
  await expect(row("Sessions")).toBeVisible();

  // Reopening and reloading the widget must preserve the conversation.
  await row("Sessions").click();
  await expect(page).toHaveURL(conversationUrl);
  await expect(session).toHaveAttribute("aria-selected", "true");
  await page.reload();
  await expect(session).toBeVisible();
  await side.getByRole("button", { name: "Close Sessions", exact: true }).click();
  await expect(tab).toBeHidden();
  await expect(page).toHaveURL(conversationUrl);
  await expect(row("Sessions")).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/tickets$/);

  await row("Sessions").click();
  await session.dragTo(page.locator('[data-workbench-panel="main"]'), { steps: 12 });
  await expect(page).toHaveURL(conversationUrl);
});
