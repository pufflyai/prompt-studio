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
  const panel = page.locator('[data-workbench-region="sidenav"]');
  const row = (name: string) => panel.getByRole("option", { name, exact: true });
  const open = row("Sessions");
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
  const emptyPinned = row("No pinned sessions");
  await drag(plan, emptyPinned, 8);
  // The preview still shows the empty row. Its removal moves Research up under the pointer.
  await expect(emptyPinned).toHaveCount(0);
  await above(plan, today);
  await drag(research, plan, 20);
  await above(research, today);
  await above(plan, research);
  await drag(research, plan, 3);
  await above(research, plan);
  await page.reload();
  await expect(open.or(plan)).toBeVisible();
  if (await open.isVisible()) await open.click();
  await above(research, plan);
  await above(plan, today);
  await drag(research, history, 8);
  await above(today, research);
  await above(plan, today);
});
