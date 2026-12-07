import { folderProjectInput } from "../helpers/folder-project";
import { createPlannerTicket } from "../helpers/planner-api";
import { expect, test } from "../scripts/session-test";
import { uiOrigin } from "../ui-server";

test("Sidenav level entry and exit retain Main and its history", async ({ page, request }) => {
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
  const backToProject = sidenav.getByRole("button", { name: "Back to project", exact: true });

  await row("Tickets").click();
  await expect(page).toHaveURL(/\/tickets$/);

  await page.emulateMedia({ reducedMotion: "no-preference" });
  await sidenav.evaluate((node) => {
    node.addEventListener("transitionrun", (event) => {
      if ((event as TransitionEvent).propertyName === "transform") {
        node.dataset.slideCount = String(Number(node.dataset.slideCount ?? 0) + 1);
      }
    });
  });
  await row("Sessions").press("Enter");
  await expect(page).toHaveURL(/\/tickets$/);
  await expect(row("Tickets")).toHaveCount(0);
  await expect(sidenav).toHaveAttribute("data-slide-count", "1");
  await expect(backToProject).toHaveCSS("border-top-width", "0px");
  await expect(row("Drop a session here")).toHaveCSS("border-top-width", "0px");
  await row("Exit session").click();
  await expect(page).toHaveURL(/\/extensions\/pstdio\.session-browser\/conversation\?resource=/);
  const conversationUrl = page.url();

  await backToProject.press("Enter");
  await expect(page).toHaveURL(conversationUrl);
  await expect(row("Sessions")).toBeFocused();

  await expect(sidenav).toHaveAttribute("data-slide-count", "2");

  // Reload follows Main; leaving that restored level still preserves the conversation.
  await row("Sessions").click();
  await expect(page).toHaveURL(conversationUrl);
  await page.reload();
  await expect(row("Exit session")).toBeVisible();
  await backToProject.click();
  await expect(page).toHaveURL(conversationUrl);
  await expect(row("Sessions")).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/tickets$/);
});
