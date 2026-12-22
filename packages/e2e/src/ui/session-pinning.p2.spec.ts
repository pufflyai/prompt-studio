import { folderProjectInput } from "../helpers/folder-project";
import { expect, test } from "../scripts/session-test";
import { uiOrigin } from "../ui-server";

test("pinned sessions keep their dragged order after reload and return to history when dragged out", async ({
  page,
  request,
}) => {
  const response = await request.post(`${uiOrigin}/v1/projects`, {
    data: folderProjectInput({ name: "Session pin order" }),
  });
  expect(response.ok()).toBe(true);
  const project = await response.json();
  for (const title of ["Plan release", "Research", "Draft notes"]) {
    const session = await request.post(`${uiOrigin}/v1/sessions`, {
      data: { project_id: project.id, title, prompt: title, agent: "pstdio.workbench-fixture.harness.fake" },
    });
    expect(session.ok()).toBe(true);
  }
  await page.addInitScript(() => localStorage.setItem("onboarding-complete", "true"));
  await page.goto(`/projects/${project.id}`);
  const open = page.locator('[data-workbench-region="sidenav"]').getByRole("option", { name: "Sessions", exact: true });
  const panel = page.locator('[data-workbench-panel="side"]');
  const row = (name: string) => panel.getByRole("option", { name, exact: true });
  await open.click();
  const plan = row("Plan release");
  const research = row("Research");
  const history = row("Draft notes");
  const today = panel.getByText("Today", { exact: true });
  const above = async (upper: typeof plan, lower: typeof plan) => {
    await expect(upper).toBeVisible();
    await expect(lower).toBeVisible();
    // The tree replaces the optimistic rows when the saved order arrives.
    await expect
      .poll(async () => {
        const [top, bottom] = await Promise.all([upper.boundingBox(), lower.boundingBox()]);
        return top !== null && bottom !== null && top.y < bottom.y;
      })
      .toBe(true);
  };
  // The tree previews each move before the server saves it.
  const drag = async (source: typeof plan, target: typeof plan, y: number) => {
    const [saved] = await Promise.all([
      page.waitForResponse("**/*.tree.onMove/execute", { timeout: 15000 }),
      source.dragTo(target, { targetPosition: { x: 40, y }, timeout: 15000 }),
    ]);
    expect(saved.ok()).toBe(true);
  };
  await drag(plan, row("Drop a session here"), 8);
  await above(plan, today);
  await drag(research, plan, 20);
  await above(research, today);
  await above(plan, research);
  await drag(research, plan, 3);
  await above(research, plan);
  await page.reload();
  await expect(open).toBeVisible();
  await above(research, plan);
  await above(plan, today);
  await drag(research, history, 8);
  await above(today, research);
  await above(plan, today);
  // A widget must still open a conversation in Main without changing its pin.
  await plan.dragTo(page.locator('[data-workbench-panel="main"]'));
  await expect(page.getByRole("navigation", { name: "breadcrumb" })).toContainText("Plan release");
  await above(plan, today);
});
