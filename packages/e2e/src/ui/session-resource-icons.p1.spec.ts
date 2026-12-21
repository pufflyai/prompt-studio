import { switchSession } from "../helpers/session-side-panel";
import { expect, test } from "../scripts/session-test";
import {
  addSideNewSession,
  createResourceActionsProject,
  prepareResourceActionsDashboard,
} from "./helpers/resource-actions";

test("a session's state updates its resource icon across navigation, breadcrumb, tab, and search", async ({
  page,
  request,
}) => {
  const project = await createResourceActionsProject(request);
  const title = "Shared resource icon for a session with a title wider than the navigation panel";
  const response = await request.post("/v1/sessions", {
    data: { project_id: project.id, title, prompt: "", agent: "pstdio.workbench-fixture.harness.fake" },
  });
  expect(response.ok()).toBe(true);
  const session = await response.json();
  await prepareResourceActionsDashboard(page, project.id);
  await page.goto(`/projects/${project.id}/extensions/pstdio.session-browser/conversations`);
  await page.getByRole("option", { name: "Sessions", exact: true }).click();
  const row = page.locator('[data-workbench-panel="side"]').getByRole("option", { name: title, exact: true });
  await row.click();
  const breadcrumb = page.getByRole("navigation", { name: "breadcrumb" });
  await expect(breadcrumb).toContainText(title);
  for (const status of ["in_progress", "failed"]) {
    expect((await request.patch(`/v1/sessions/${session.id}/status`, { data: { status } })).ok()).toBe(true);
    const label = `Session status: ${status.replace("_", " ")}`;
    await expect(breadcrumb.locator(`[aria-label="${label}"]`)).toBeVisible();
    await expect(row.locator(`[aria-label="${label}"]`)).toBeVisible();
  }
  // Moving across a clipped title to the status must give the icon priority.
  await row.hover({ position: { x: 100, y: 12 } });
  await row.getByRole("img", { name: "Session status: failed" }).hover();
  // The outgoing tooltip stays mounted while its exit animation finishes.
  const openTooltip = page.getByRole("tooltip").and(page.locator('[data-state="open"]'));
  const nav = page.locator('[data-workbench-region="sidenav"]');
  const expectBesideNav = async () => {
    await expect(openTooltip).toHaveAttribute("data-placement", "right");
    const panel = (await nav.boundingBox())!;
    await expect.poll(async () => (await openTooltip.boundingBox())?.x).toBeGreaterThanOrEqual(panel.x + panel.width);
  };
  await expect(openTooltip).toHaveText("Session status: failed");
  await expectBesideNav();
  await row.hover({ position: { x: 100, y: 12 } });
  await expect(openTooltip).toHaveText(title);
  await expectBesideNav();
  // Switching to an already displayed resource focuses its existing viewer. Leave Main
  // before selecting this session in Side so the test exercises a real Side placement.
  await page.getByRole("option", { name: "Home", exact: true }).click();
  await expect(breadcrumb).toHaveText("Home");
  const newSession = await addSideNewSession(page);
  await newSession.click({ button: "right" });
  await switchSession(page, title);
  await page.keyboard.press("Escape");
  await page.getByRole("option", { name: "Sessions", exact: true }).click();
  await expect(row).toBeVisible();
  const tab = page.locator('[data-workbench-panel-header="side"]').getByRole("tab", { name: title, exact: true });

  for (const status of ["in_progress", "failed"]) {
    expect((await request.patch(`/v1/sessions/${session.id}/status`, { data: { status } })).ok()).toBe(true);
    const label = `Session status: ${status.replace("_", " ")}`;
    await expect(row.locator(`[aria-label="${label}"]`)).toBeVisible();
    await expect(tab.locator(`[aria-label="${label}"]`)).toBeVisible();
  }
  await tab.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Switch session", exact: true }).click();
  const picker = page.getByRole("dialog", { name: "Switch session", exact: true });
  await picker.getByRole("textbox").fill(title);
  await expect(picker.getByRole("img", { name: "Session status: failed" })).toBeVisible();
});
