import { fakeHarnessId } from "../helpers/session-side-panel";
import { expect, test } from "../scripts/session-test";
import { createResourceActionsProject, prepareResourceActionsDashboard } from "./helpers/resource-actions";

test("dragging into Pinned saves sessions across reloads", async ({ page, request }) => {
  const project = await createResourceActionsProject(request);
  const first = "Research to pin";
  const second = "Planning to pin";
  for (const title of [first, second]) {
    const response = await request.post("/v1/sessions", {
      data: { project_id: project.id, title, prompt: "", agent: fakeHarnessId },
    });
    expect(response.ok()).toBe(true);
  }
  await prepareResourceActionsDashboard(page, project.id);
  await page.goto(`/projects/${project.id}/extensions/pstdio.session-browser/conversations`);
  const nav = page.locator('[data-workbench-region="sidenav"]');
  const row = (title: string) => nav.getByRole("option", { name: title, exact: true });
  const openMenu = page.locator("[role=menu][data-state=open]");
  const menuItem = (name: string) => openMenu.getByRole("menuitem", { name, exact: true });
  await expect(row(first)).toBeVisible();
  await row(first).click();
  await expect(page.getByRole("navigation", { name: "breadcrumb" })).toContainText(first);
  const openSessionUrl = page.url();

  const drag = async (source: string, target: string) => {
    const from = (await row(source).boundingBox())!;
    const to = (await row(target).boundingBox())!;
    const targetRow = nav
      .locator('[data-tree-list-row="node"]')
      .filter({ has: page.getByRole("option", { name: target, exact: true }) });
    const sourcePoint = { x: from.x + from.width / 2, y: from.y + from.height / 2 };
    const targetPoint = { x: to.x + to.width / 2, y: to.y + to.height / 2 };
    await page.mouse.move(sourcePoint.x, sourcePoint.y);
    await page.mouse.down();
    await page.mouse.move(sourcePoint.x, sourcePoint.y + 8, { steps: 4 });
    await page.mouse.move(targetPoint.x, targetPoint.y, { steps: 12 });
    // Native dragover may need a second pointer move over the drop target.
    await page.mouse.move(targetPoint.x, targetPoint.y);
    await expect(targetRow.locator("[data-tree-list-drop-indicator]")).toBeVisible();
    const [response] = await Promise.all([
      page.waitForResponse("**/pstdio.session-browser.view.list.tree.onMove/execute"),
      page.mouse.up(),
    ]);
    expect(response.ok()).toBe(true);
    expect(response.request().postDataJSON().params).toMatchObject({
      source: { label: source },
      target: { label: target },
    });
  };

  const openRowMenu = async (title: string) => {
    await row(title).click({ button: "right" });
  };
  const expectPinAction = (title: string, action: "Pin session" | "Unpin session") =>
    expect
      .poll(async () => {
        await openRowMenu(title);
        const menuId = await openMenu.getAttribute("id");
        expect(menuId).toBeTruthy();
        const visible = await menuItem(action).isVisible();
        await page.keyboard.press("Escape");
        // A closing row menu can still overlap the next drag until its exit animation ends.
        await page.locator(`[id="${menuId}"]`).waitFor({ state: "detached" });
        return visible;
      })
      .toBe(true);

  await expect(row("Drop a session here")).toBeVisible();
  await drag(first, "Drop a session here");
  await expectPinAction(first, "Unpin session");
  await drag(second, first);
  await expectPinAction(second, "Unpin session");
  await expect(page).toHaveURL(openSessionUrl);
  await page.reload();
  await expectPinAction(first, "Unpin session");
  await openRowMenu(second);
  await menuItem("Unpin session").click();
  await expectPinAction(second, "Pin session");
});
