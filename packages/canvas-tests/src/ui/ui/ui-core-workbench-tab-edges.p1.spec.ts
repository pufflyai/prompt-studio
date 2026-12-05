import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

const release = "packages/ui-core/examples/gallery/workbench.canvas.tsx#Workbench";

test("dropping a tab on a closed dock edge opens it there and updates its toggle icon", async ({ page }) => {
  const frame = await openCanvasPreview(page, release);
  await frame.getByRole("button", { name: "Hide Side panel" }).click();
  const main = frame.getByRole("region", { name: "Main panel", exact: true });
  for (const [pane, edge, name] of [
    ["side", "left", "Release checklist"],
    ["bottom", "top", "Release notes"],
  ] as const) {
    const tab = main.getByRole("tab", { name, exact: true });
    const from = (await tab.boundingBox())!;
    const boundary = frame.locator(`[data-dock-boundary="${pane}"]`);
    const to = (await boundary.boundingBox())!;
    const x = edge === "left" ? to.x + 3 : to.x + to.width * 0.8;
    const y = edge === "top" ? to.y + 3 : to.y + to.height / 2;
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(x, y, { steps: 10 });
    await expect(boundary).toHaveAttribute("data-tab-drop-edge", edge);
    if (pane === "side") {
      await page.keyboard.press("Escape");
      await page.mouse.up();
      await expect(boundary).not.toHaveAttribute("data-tab-drop-edge", edge);
      await expect(frame.getByRole("button", { name: "Show Side panel" })).toBeVisible();
      await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
      await page.mouse.down();
      await page.mouse.move(x, y, { steps: 10 });
    }
    await page.mouse.up();
    const target = frame.locator(`[data-workbench-pane="${pane}"]`);
    await expect(target.getByRole("tab", { name, selected: true })).toBeVisible();
    await expect(tab).toHaveCount(0);
    if (pane === "side") await expect(frame.locator('[data-panel-toggle="side"] svg')).toHaveClass(/panel-left/);
  }
  await expect(main).toBeVisible();
  await frame.getByRole("button", { name: "Review activity", exact: true }).click();
  await expect(frame.locator('[data-panel-toggle="bottom"] svg')).toHaveClass(/panel-top/);
});

test("only the vicinity of a panel grip reveals it on hover", async ({ page }) => {
  const frame = await openCanvasPreview(page, release);
  const grip = frame.getByRole("button", { name: "Move Side panel", exact: true });
  await frame.getByRole("textbox", { name: "Message", exact: true }).hover();
  await expect(grip).toHaveCSS("opacity", "0");
  await grip.hover();
  await expect(grip).toHaveCSS("opacity", "1");
});

test("Scribble moves a document tab into a closed Side dock", async ({ page }) => {
  const frame = await openCanvasPreview(
    page,
    "packages/ui-core/examples/gallery/showcases/scribble.canvas.tsx#Scribble",
  );
  await frame.getByRole("treeitem", { name: "Field notes", exact: true }).click();
  const editor = frame.getByRole("textbox", { name: "Edit Field notes" });
  await editor.press("ControlOrMeta+End");
  await editor.press("Enter");
  await editor.pressSequentially("Keep this observation.");
  const tab = frame.getByRole("tab", { name: "Field notes", exact: true });
  const start = (await tab.boundingBox())!;
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(start.x + start.width / 2, start.y + start.height + 30, { steps: 6 });
  const target = frame.locator('[data-dock-boundary="side"]');
  const end = (await target.boundingBox())!;
  await page.mouse.move(end.x + 3, end.y + end.height / 2, { steps: 8 });
  await expect(target).toHaveAttribute("data-tab-drop-edge", "left");
  await page.mouse.up();
  await expect(frame.locator('[data-dock-region="side"]').getByRole("heading", { name: "Field notes" })).toBeVisible();
  await expect(
    frame.locator('[data-dock-region="side"]').getByRole("textbox", { name: "Edit Field notes" }),
  ).toContainText("Keep this observation.");
  await expect(frame.locator('[data-dock-region="side"]').getByRole("tab", { name: "Field notes" })).toBeFocused();
  await expect(frame.getByRole("button", { name: "Reading desk" }).locator("svg")).toHaveClass(/panel-left/);
  await expect(frame.locator("[data-floating-panel]")).toHaveCount(0);
});
