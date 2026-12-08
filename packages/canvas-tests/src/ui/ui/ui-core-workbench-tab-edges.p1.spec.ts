import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

import { openWorkbenchNotes } from "./open-workbench-notes";

test("dropping a tab on a closed dock edge opens it there and updates its toggle icon", async ({ page }) => {
  const frame = await openWorkbenchNotes(page);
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
    const target = frame.locator(`[data-workbench-pane="${pane}"]`);
    const incoming = target.locator("[data-incoming-tab]");
    await expect(incoming).toHaveText(name, { useInnerText: true });
    await expect(incoming).toBeVisible();
    if (pane === "side") expect((await target.boundingBox())!.x).toBeLessThan((await main.boundingBox())!.x);
    else expect((await target.boundingBox())!.y).toBeLessThan((await main.boundingBox())!.y);
    if (pane === "side") {
      await page.keyboard.press("Escape");
      await page.mouse.up();
      await expect(incoming).toHaveCount(0);
      await expect(target).toBeHidden();
      await expect(frame.getByRole("button", { name: "Show Side panel" })).toBeVisible();
      await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
      await page.mouse.down();
      await page.mouse.move(x, y, { steps: 10 });
    }
    await page.mouse.up();
    await expect(target.getByRole("tab", { name, selected: true })).toBeVisible();
    await expect(tab).toHaveCount(0);
    if (pane === "side") await expect(frame.locator('[data-panel-toggle="side"] svg')).toHaveClass(/panel-left/);
  }
  await expect(main).toBeVisible();
  await frame.getByRole("treeitem", { name: "Review activity", exact: true }).click();
  await expect(frame.locator('[data-panel-toggle="bottom"] svg')).toHaveClass(/panel-top/);
});

test("panel headers can be dragged without a dedicated grip", async ({ page }) => {
  const frame = await openWorkbenchNotes(page);
  const move = frame.getByRole("group", { name: "Move Side panel", exact: true });
  const tray = move.locator("[data-tab-tray]");
  await expect(move.getByRole("button", { name: "Move Side panel" })).toHaveCount(0);
  await expect(tray).toHaveCSS("cursor", "grab");
  await move.focus();
  await expect(move).toBeFocused();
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
  const preview = frame.locator('[data-workbench-pane="side"] [data-incoming-tab]');
  await expect(preview).toHaveText("Field notes", { useInnerText: true });
  await expect(preview).toBeVisible();
  await page.mouse.up();
  await expect(frame.locator('[data-dock-region="side"]').getByRole("heading", { name: "Field notes" })).toBeVisible();
  await expect(
    frame.locator('[data-dock-region="side"]').getByRole("textbox", { name: "Edit Field notes" }),
  ).toContainText("Keep this observation.");
  await expect(frame.locator('[data-dock-region="side"]').getByRole("tab", { name: "Field notes" })).toBeFocused();
  await expect(frame.getByRole("button", { name: "Reading desk" }).locator("svg")).toHaveClass(/panel-left/);
  await expect(frame.locator("[data-floating-panel]")).toHaveCount(0);
});

test("the last Side tab moves its panel to the opposite edge with its chat draft intact", async ({ page }) => {
  const frame = await openWorkbenchNotes(page);
  const side = frame.getByRole("region", { name: "Side panel", exact: true });
  const main = frame.getByRole("region", { name: "Main panel", exact: true });
  const draft = side.getByRole("textbox", { name: "Message", exact: true });
  await draft.fill("Keep this draft");
  const tab = side.getByRole("tab", { name: "Review session" });
  const start = (await tab.boundingBox())!;
  const boundary = (await main.boundingBox())!;
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(boundary.x + 3, boundary.y + boundary.height / 2, { steps: 12 });
  await expect.poll(async () => (await side.boundingBox())!.x < (await main.boundingBox())!.x).toBe(true);
  await page.mouse.up();
  await expect(side.getByRole("tab", { selected: true })).toHaveAccessibleName("Review session");
  expect((await side.boundingBox())!.x).toBeLessThan((await main.boundingBox())!.x);
  await expect(draft).toHaveValue("Keep this draft");
});

test("moving Bottom into closed Side preserves both trays and the session draft", async ({ page }) => {
  const frame = await openWorkbenchNotes(page);
  const side = frame.getByRole("region", { name: "Side panel", exact: true });
  const bottom = frame.getByRole("region", { name: "Bottom panel", exact: true });
  await side.getByRole("textbox", { name: "Message", exact: true }).fill("Check the output");
  await frame.getByRole("button", { name: "Hide Side panel" }).click();
  await frame.getByRole("button", { name: "Show Bottom panel" }).click();
  const grip = frame.getByRole("group", { name: "Move Bottom panel", exact: true });
  await grip.press("Space");
  await grip.press("ArrowRight");
  await grip.press("Enter");
  await expect(bottom).toBeHidden();
  await expect(side.getByRole("tab", { name: "Output", selected: true })).toBeFocused();
  await frame.getByRole("button", { name: "Show Bottom panel" }).click();
  const input = bottom.getByRole("textbox", { name: "Message", exact: true });
  await expect(input).toHaveValue("Check the output");
  await bottom.getByRole("button", { name: "Attach a file" }).click();
  await frame.getByRole("option", { name: "release-notes.md" }).click();
  await input.press("Enter");
  await expect(bottom.getByText("release-notes.md", { exact: true })).toContainText("release-notes.md");
  await expect(input).toHaveValue("");
});

test("pinning a preview and reopening a closed tab preserve the selected resource", async ({ page }) => {
  const frame = await openWorkbenchNotes(page);
  const main = frame.getByRole("region", { name: "Main panel", exact: true });
  const tab = main.getByRole("tab", { name: "Handoff notes", exact: true });
  await frame.getByRole("treeitem", { name: "Handoff notes", exact: true }).click();
  await tab.press("Shift+F10");
  await frame.getByRole("menuitem", { name: "Pin tab", exact: true }).click();
  await frame.getByRole("treeitem", { name: "Review activity", exact: true }).click();
  await expect(tab).toBeVisible();
  await tab.press("Shift+F10");
  await frame.getByRole("menuitem", { name: "Close tab", exact: true }).click();
  await expect(tab).toHaveCount(0);
  await main.getByRole("tab", { selected: true }).press("Alt+Shift+r");
  await expect(tab).toBeFocused();
  await expect(tab).toHaveAttribute("aria-selected", "true");
});
