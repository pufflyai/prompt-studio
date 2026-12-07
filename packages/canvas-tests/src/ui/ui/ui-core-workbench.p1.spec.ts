import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

const workbench = "packages/ui-core/examples/gallery/workbench.canvas.tsx#Workbench";

test("the workbench adds panels, moves live tabs, and keeps edits across placement changes", async ({ page }) => {
  const frame = await openCanvasPreview(page, workbench);
  const main = frame.getByRole("region", { name: "Main panel", exact: true });
  const side = frame.getByRole("region", { name: "Side panel", exact: true });
  const bottom = frame.getByRole("region", { name: "Bottom panel", exact: true });
  const note = frame.getByRole("treeitem", { name: "Handoff notes", exact: true });
  await note.click();
  await expect(main.getByRole("tab", { name: "Handoff notes", selected: true })).toBeVisible();
  const draft = main.getByRole("textbox", { name: "Handoff notes", exact: true });
  await draft.fill("Keep this draft when moving the tab.");

  await frame.getByRole("button", { name: "Show Bottom panel", exact: true }).click();
  await expect(bottom.getByRole("tab", { name: "Output", selected: true })).toBeVisible();
  const splitter = frame.getByRole("separator", { name: "Resize Bottom panel" });
  const size = await splitter.getAttribute("aria-valuenow");
  await splitter.press("ArrowUp");
  await expect(splitter).not.toHaveAttribute("aria-valuenow", size ?? "");

  const tab = main.getByRole("tab", { name: "Handoff notes", exact: true });
  await tab.press("Alt+ArrowLeft");
  await expect(main.getByRole("tablist", { name: "Main panel tabs" }).getByRole("tab").nth(1)).toHaveAccessibleName(
    "Handoff notes",
  );
  await tab.press("Shift+F10");
  await frame.getByRole("menuitem", { name: "Move to Side panel", exact: true }).click();
  await expect(main.getByRole("tab", { name: "Handoff notes", exact: true })).toHaveCount(0);
  await expect(side.getByRole("textbox", { name: "Handoff notes", exact: true })).toHaveText(
    "Keep this draft when moving the tab.",
  );
  await expect(note).not.toHaveAttribute("aria-selected", "true");

  await frame.getByRole("button", { name: "Hide Side panel", exact: true }).click();
  await expect(side).not.toBeVisible();
  await frame.getByRole("button", { name: "Show Side panel", exact: true }).click();
  await expect(side.getByRole("textbox", { name: "Handoff notes", exact: true })).toHaveText(
    "Keep this draft when moving the tab.",
  );
  await side.getByRole("button", { name: "Close Handoff notes", exact: true }).click();
  await expect(side.getByRole("tab", { name: "Review session", selected: true })).toBeFocused();
});

test("resource browsing and cross-panel dragging use a single tab per resource", async ({ page }) => {
  const frame = await openCanvasPreview(page, workbench);
  const main = frame.getByRole("region", { name: "Main panel", exact: true });
  const side = frame.getByRole("region", { name: "Side panel", exact: true });
  await frame.getByRole("button", { name: "Browse resources", exact: true }).click();
  const search = frame.getByRole("combobox", { name: "Search resources" });
  await search.fill("checklist");
  await search.press("Escape");
  await expect(search).toHaveValue("");
  await search.fill("checklist");
  await frame.getByRole("option", { name: "Release checklist", exact: true }).click();
  const source = main.getByRole("tab", { name: "Release checklist", selected: true });
  const destination = side.getByRole("tablist", { name: "Side panel tabs" });
  const from = (await source.boundingBox())!;
  const to = (await destination.boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 10 });
  await page.mouse.up();
  await expect(source).toHaveCount(0);
  await expect(side.getByRole("tab", { name: "Release checklist", selected: true })).toBeVisible();
  await frame.getByRole("treeitem", { name: "Release checklist", exact: true }).click();
  await expect(side.getByRole("tab", { name: "Release checklist", exact: true })).toHaveCount(0);
  await expect(main.getByRole("tab", { name: "Release checklist", selected: true })).toBeVisible();

  await main.getByRole("button", { name: "Add tab to Main panel", exact: true }).click();
  await frame.getByRole("menuitem", { name: "New note", exact: true }).click();
  const title = main.getByRole("textbox", { name: "Note title", exact: true });
  await title.fill("Release decision");
  await expect(main.getByRole("tab", { name: "Release decision", selected: true })).toBeVisible();
  await main.getByRole("button", { name: "Go back", exact: true }).click();
  await expect(main.getByRole("tab", { name: "Release checklist", selected: true })).toBeVisible();
  await main.getByRole("button", { name: "Go forward", exact: true }).click();
  await expect(title).toHaveValue("Release decision");
});

test("docked panels follow the Workbench frame and preserve their size through collapse", async ({ page }) => {
  const frame = await openCanvasPreview(page, workbench);
  const main = frame.getByRole("region", { name: "Main panel", exact: true });
  const side = frame.getByRole("region", { name: "Side panel", exact: true });
  const bottom = frame.getByRole("region", { name: "Bottom panel", exact: true });
  const bounds = (region: typeof main) => region.evaluate((el) => el.getBoundingClientRect().toJSON());
  await expect(main).toHaveCSS("border-top-left-radius", "8px");
  await expect(main.locator("[data-tab-tray]")).toHaveCSS("height", "40px");
  await expect(main.getByRole("tab", { name: "Release notes" })).toHaveCSS("height", "24px");
  await expect(main.getByRole("button", { name: "Close Release notes" })).toHaveCSS("width", "16px");
  const last = main.locator("[data-closable-tab]").last();
  const close = last.locator("[data-tab-close]");
  await expect(close).toHaveCSS("visibility", "hidden");
  await last.hover();
  await expect(close).toHaveCSS("visibility", "visible");
  const add = main.getByRole("button", { name: "Add tab to Main panel" });
  expect((await bounds(add)).left - (await bounds(last)).right).toBeCloseTo(2, 0);
  await frame.getByRole("button", { name: "Show Bottom panel" }).click();
  const editor = await bounds(main);
  const output = await bounds(bottom);
  const review = await bounds(side);
  expect(output.left).toBeCloseTo(editor.left, 0);
  expect(output.right).toBeCloseTo(editor.right, 0);
  expect(output.top - editor.bottom).toBeCloseTo(4, 0);
  expect(review.left - editor.right).toBeCloseTo(4, 0);
  expect(review.bottom).toBeCloseTo(output.bottom, 0);
  const handle = frame.getByRole("separator", { name: "Resize Side panel" });
  await handle.press("ArrowLeft");
  const width = (await bounds(side)).width;
  expect(width).toBeGreaterThan(review.width);
  await handle.press("Enter");
  await expect(side).not.toBeVisible();
  await expect(frame.getByRole("button", { name: "Show Side panel" })).toHaveAttribute("aria-pressed", "false");
  await handle.press("Enter");
  await expect(side).toBeVisible();
  expect((await bounds(side)).width).toBeCloseTo(width, 0);
});

test("crowded tabs share space, reveal the selection, and leave the panel actions reachable", async ({ page }) => {
  const frame = await openCanvasPreview(page, workbench);
  const side = frame.getByRole("region", { name: "Side panel", exact: true });
  const list = side.getByRole("tablist", { name: "Side panel tabs" });
  const add = side.getByRole("button", { name: "Add tab to Side panel" });
  for (let index = 0; index < 9; index++) {
    await add.click();
    await frame.getByRole("menuitem", { name: "New note", exact: true }).click();
    await side.getByRole("textbox", { name: "Note title" }).fill(`Review document with a long title ${index}`);
  }
  const metrics = () =>
    list.evaluate((strip) => {
      const row = strip.getBoundingClientRect();
      const items = [...strip.querySelectorAll<HTMLElement>("[data-closable-tab]")];
      const selected = strip
        .querySelector("[aria-selected=true]")!
        .closest("[data-closable-tab]")!
        .getBoundingClientRect();
      return {
        widths: items.map((item) => item.offsetWidth),
        overflow: strip.scrollWidth - strip.clientWidth,
        scroll: strip.scrollLeft,
        visible: selected.left >= row.left - 1 && selected.right <= row.right + 1,
        verticalOverflow: strip.scrollHeight - strip.clientHeight,
      };
    });
  const crowded = await metrics();
  expect(crowded.overflow).toBeGreaterThan(0);
  expect(new Set(crowded.widths)).toEqual(new Set([48]));
  expect(crowded.verticalOverflow).toBe(0);
  expect(crowded.visible).toBe(true);
  expect(crowded.scroll).toBeGreaterThan(0);
  await list.hover();
  await page.mouse.wheel(0, -600);
  await expect.poll(async () => (await metrics()).scroll).toBe(0);
  await list.getByRole("tab", { name: "Review session" }).click();
  await list.getByRole("tab", { name: "Review session" }).press("End");
  await expect(list.getByRole("tab", { name: "Review document with a long title 8" })).toBeFocused();
  await expect.poll(async () => (await metrics()).visible).toBe(true);
  await frame.getByRole("button", { name: "Hide Side panel" }).click();
  await expect(frame.getByRole("button", { name: "Show Side panel" })).toBeFocused();
});

test("canceling a cross-panel tab drag clears its insertion marker and keeps both tab strips intact", async ({
  page,
}) => {
  const frame = await openCanvasPreview(page, workbench);
  const main = frame.getByRole("region", { name: "Main panel", exact: true });
  const side = frame.getByRole("region", { name: "Side panel", exact: true });
  const source = main.getByRole("tab", { name: "Release checklist" });
  const target = side.getByRole("tab", { name: "Review session" });
  const from = (await source.boundingBox())!;
  const to = (await target.boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + 2, to.y + to.height / 2, { steps: 10 });
  await expect(side.locator("[data-drop-edge=before]")).toContainText("Review session");
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(frame.locator("[data-workbench-drop], [data-drop-edge]")).toHaveCount(0);
  await expect(source).toBeVisible();
  await expect(side.getByRole("tab")).toHaveCount(1);
});

test("narrow Workbench frames stack the panels and keep the editor controls in view", async ({ page }) => {
  const frame = await openCanvasPreview(page, workbench);
  const canvas = page.frameLocator("[data-verification-host]").locator(`[data-canvas-item="${workbench}"] iframe`);
  await canvas.evaluate((el) => {
    el.style.setProperty("width", "390px", "important");
  });
  const main = frame.getByRole("region", { name: "Main panel", exact: true });
  const side = frame.getByRole("region", { name: "Side panel", exact: true });
  await expect(frame.getByRole("separator", { name: "Resize Side panel" })).toHaveAttribute(
    "aria-orientation",
    "horizontal",
  );
  const editor = await main.evaluate((el) => el.getBoundingClientRect().toJSON());
  const review = await side.evaluate((el) => el.getBoundingClientRect().toJSON());
  expect(editor.width).toBeGreaterThan(375);
  expect(review.width).toBeCloseTo(editor.width, 0);
  expect(review.top - editor.bottom).toBeCloseTo(4, 0);
  const action = await frame
    .getByRole("button", { name: "Show Bottom panel", exact: true })
    .evaluate((el) => el.getBoundingClientRect().right);
  expect(action).toBeLessThan(editor.right);
});

test("the navigation divider can close and reopen the same resource tree by dragging its edge", async ({ page }) => {
  const frame = await openCanvasPreview(page, workbench);
  const tree = frame.getByRole("navigation", { name: "Project navigation" });
  const handle = frame.getByRole("separator", { name: "Resize navigation" });
  const nav = (await tree.boundingBox())!;
  const divider = (await handle.boundingBox())!;
  const y = divider.y + divider.height / 2;
  await page.mouse.move(divider.x + divider.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(nav.x + 5, y, { steps: 10 });
  await page.mouse.up();
  await expect(tree).toHaveCount(0);
  await expect(frame.getByRole("button", { name: "Show navigation" })).toHaveAttribute("aria-pressed", "false");
  const edge = (await handle.boundingBox())!;
  await page.mouse.move(edge.x + edge.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(divider.x, y, { steps: 10 });
  await page.mouse.up();
  await expect(tree.getByRole("treeitem", { name: "Release notes", selected: true })).toBeVisible();
  await expect(frame.getByRole("button", { name: "Hide navigation" })).toHaveAttribute("aria-pressed", "true");
});

// Keyboard navigation must restore the originating row even when the transition is disabled.
for (const reducedMotion of ["no-preference", "reduce"] as const) {
  test(`session subnavigation returns focus with ${reducedMotion} motion`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion });
    const frame = await openCanvasPreview(page, workbench);
    const navigation = frame.getByRole("navigation", { name: "Project navigation" });
    const sessions = navigation.getByRole("button", { name: "Sessions", exact: true });
    const back = navigation.getByRole("button", { name: "Back to project", exact: true });
    const track = navigation.locator(".pstdio-nested-navigation-track");
    if (reducedMotion === "reduce") await expect(track).toHaveCSS("transition-duration", "0s");
    else await expect(track).not.toHaveCSS("transition-duration", "0s");

    await sessions.press("Enter");
    await expect(back).toBeFocused();
    await expect(back).toHaveCSS("border-top-width", "0px");
    await expect(navigation.getByRole("treeitem", { name: "Drop a session here" })).toHaveCSS(
      "border-top-width",
      "0px",
    );
    await back.press("Enter");
    await expect(sessions).toBeFocused();
  });
}
