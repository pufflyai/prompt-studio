import { openSessionList, sessionListPath, sessionRow } from "../helpers/session-list";
import { openViewActions, viewAction } from "../helpers/view-actions";
import { expect, test } from "../scripts/session-test";
import {
  createResourceActionsProject,
  openSessionSidePanel,
  prepareResourceActionsDashboard,
} from "./helpers/resource-actions";

test("a session's state updates its resource icon across the list, breadcrumb, tab, and search", async ({
  page,
  request,
}) => {
  const project = await createResourceActionsProject(request);
  const title = "Shared resource icon";
  const response = await request.post("/v1/sessions", {
    data: { project_id: project.id, title, prompt: "", agent: "pstdio.workbench-fixture.harness.fake" },
  });
  expect(response.ok()).toBe(true);
  const session = await response.json();
  await prepareResourceActionsDashboard(page, project.id);
  await page.goto(sessionListPath(project.id));
  const row = sessionRow(page, title);
  const setStatus = async (status: string) => {
    expect((await request.patch(`/v1/sessions/${session.id}/status`, { data: { status } })).ok()).toBe(true);
    return `[aria-label="Session status: ${status.replace("_", " ")}"]`;
  };
  for (const status of ["in_progress", "failed"]) await expect(row.locator(await setStatus(status))).toBeVisible();
  await row.getByRole("img", { name: "Session status: failed" }).hover();
  // The outgoing tooltip stays mounted while its exit animation finishes.
  const openTooltip = page.getByRole("tooltip").and(page.locator('[data-state="open"]'));
  await expect(openTooltip).toHaveText("Session status: failed");
  await row.click();
  const breadcrumb = page.getByRole("navigation", { name: "breadcrumb" });
  await expect(breadcrumb).toContainText(title);
  for (const status of ["in_progress", "failed"])
    await expect(breadcrumb.locator(await setStatus(status))).toBeVisible();
  // Switching to an already displayed resource focuses its existing viewer. Leave Main
  // before selecting this session in Side so the test exercises a real Side placement.
  await openSessionList(page);
  await openSessionSidePanel(page, title);
  await page.keyboard.press("Escape");
  await expect(row).toBeVisible();
  const tab = page.locator('[data-workbench-panel-header="side"]').getByRole("tab", { name: title, exact: true });
  for (const status of ["in_progress", "failed"]) {
    const icon = await setStatus(status);
    await expect(row.locator(icon)).toBeVisible();
    await expect(tab.locator(icon)).toBeVisible();
  }
  await tab.click();
  await openViewActions(page, "side");
  await viewAction(page, "Switch session", "side").click();
  const picker = page.getByRole("dialog", { name: "Switch session", exact: true });
  await picker.getByRole("textbox").fill(title);
  await expect(picker.getByRole("img", { name: "Session status: failed" })).toBeVisible();
});
