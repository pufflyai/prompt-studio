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
  await open.click();
  const panel = page.locator('[data-workbench-panel="side"]');
  const row = (name: string) => panel.getByRole("option", { name, exact: true });
  const plan = row("Plan release");
  const research = row("Research");
  const history = row("Draft notes");
  const today = panel.getByText("Today", { exact: true });
  const above = async (upper: typeof plan, lower: typeof plan) => {
    await expect(upper).toBeVisible();
    await expect(lower).toBeVisible();
    await expect.poll(async () => (await upper.boundingBox())!.y < (await lower.boundingBox())!.y).toBe(true);
  };
  // The tree previews each move before the server saves it.
  const drag = async (source: typeof plan, target: typeof plan, y: number) => {
    const saved = page.waitForResponse("**/*.tree.onMove/execute");
    await source.dragTo(target, { targetPosition: { x: 40, y } });
    expect((await saved).ok()).toBe(true);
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
  if (!(await panel.isVisible())) await open.click();
  await above(research, plan);
  await above(plan, today);
  await drag(research, history, 8);
  await above(today, research);
  await above(plan, today);
});
