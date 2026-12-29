import { expect, type Locator, type Page } from "@playwright/test";

export const verifyPanelInsertionTargets = async (page: Page) => {
  const main = page.locator('[data-workbench-panel="main"]');
  const mainHeader = page.locator('[data-workbench-tab-tray="main"]');
  await expect(mainHeader).toBeVisible();
  await mainHeader.getByRole("button", { name: "Add panel", exact: true }).click();
  await page.getByRole("menuitem", { name: "Open terminal", exact: true }).click();
  await expect(main.getByRole("tab", { selected: true })).toBeVisible();
  for (const [region, edge] of [
    ["side", "left"],
    ["secondary", "top"],
  ] as const) {
    const header = page.getByLabel(region === "side" ? "Side panel header" : "Bottom panel header", { exact: true });
    await expect(header).toHaveAttribute("data-panel-draggable", "true");
    await header.focus();
    await header.press("Shift+F10");
    await expect(page.getByRole("menuitem", { name: /^Move panel to / })).toHaveCount(1);
    await expect(page.getByRole("menuitem", { name: `Move panel to the ${edge}`, exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    const original = (await main.boundingBox())!;
    const source = (await header.boundingBox())!;
    await page.mouse.move(source.x + 3, source.y + source.height / 2);
    await page.mouse.down();
    await page.mouse.move(source.x + 15, source.y + source.height / 2, { steps: 3 });
    const panel = page.locator(`[data-workbench-panel="${region}"]:visible`);
    const home = (await panel.boundingBox())!;
    await page.mouse.move(original.x + original.width / 3, original.y + original.height / 3, { steps: 6 });
    await expect(header).toHaveAttribute("data-panel-dragging", "true");
    // The live panel follows the pointer and Main slides aside. Neither changes size.
    await expect(page.locator("[data-workbench-edge-hit], [data-workbench-edge-drop]")).toHaveCount(0);
    const axis = region === "side" ? "x" : "y";
    const extent = region === "side" ? "width" : "height";
    await expect.poll(async () => (await main.boundingBox())![axis] - original[axis]).toBeGreaterThan(home[extent] - 2);
    const carried = (await panel.boundingBox())!;
    expect(carried[axis]).toBeLessThan(home[axis]);
    for (const [now, before] of [
      [carried, home],
      [(await main.boundingBox())!, original],
    ] as const) {
      expect(now.width).toBeCloseTo(before.width, 0);
      expect(now.height).toBeCloseTo(before.height, 0);
    }
    await page.mouse.up();
    await expect.poll(async () => Math.abs((await panel.boundingBox())![axis] - original[axis])).toBeLessThan(2);
  }
  // The header that names the page is above it, in the App header.
  const mainDragHeader = page.locator('[data-workbench-panel-drag="main"]:visible');
  await expect(mainDragHeader).toBeVisible();
  // Grab the unused edge of Main's own tray below the application header.
  const handle = mainHeader;
  const source = (await handle.boundingBox())!;
  await page.mouse.move(source.x + 3, source.y + source.height / 2);
  await expect(handle).toHaveCSS("cursor", "grab");
  await page.mouse.down();
  await page.mouse.move(source.x + 23, source.y + source.height / 2, { steps: 4 });
  await expect(page.locator("[data-workbench-panel-drag-shield]")).toHaveCSS("cursor", "grabbing");
  await expect(page.locator("[data-workbench-edge-drop][data-drop-active]")).toHaveCount(0);
  await page.mouse.up();
  await page.reload();
  // The collection must restore its tab policy before its placement menu is ready.
  await expect(main.getByRole("tab", { selected: true })).toBeVisible();
  for (const region of ["side", "secondary"] as const) {
    const panel = page.locator(`[data-workbench-panel="${region}"]:visible`);
    await expect(panel).toBeVisible();
    await expect
      .poll(async () => {
        const moved = await panel.boundingBox();
        const content = await main.boundingBox();
        if (!moved || !content) return false;
        return region === "side" ? moved.x < content.x : moved.y < content.y;
      })
      .toBe(true);
    const header = page.getByLabel(region === "side" ? "Side panel header" : "Bottom panel header", { exact: true });
    await expect(header).toHaveAttribute("data-panel-draggable", "true");
    await header.focus();
    await expect(header).toBeFocused();
    await header.press("Shift+F10");
    // Side now has a neighbor on each side of it.
    await expect(page.getByRole("menuitem", { name: /^Move panel to / })).toHaveCount(region === "side" ? 2 : 1);
    await expect(
      page.getByRole("menuitem", { name: `Move panel to the ${region === "side" ? "right" : "bottom"}`, exact: true }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
  }
  await verifyNearbyTabTargets(page);
};

const verifyNearbyTabTargets = async (page: Page) => {
  const nav = page.locator('[data-workbench-panel-drag="sidenav"]');
  // Past Side, then past Main.
  for (const neighbor of ["side", "main"]) {
    const beside = page.locator(`[data-workbench-panel="${neighbor}"]:visible`);
    await nav.focus();
    await nav.press("Shift+F10");
    await page.getByRole("menuitem", { name: "Move panel to the right", exact: true }).click();
    await expect.poll(async () => (await nav.boundingBox())!.x > (await beside.boundingBox())!.x).toBe(true);
  }
  const navToggle = page.getByRole("button", { name: /^(Show|Hide) Sidenav$/ });
  await expect(navToggle.locator(".chakra-icon")).toHaveCSS("transform", "matrix(-1, 0, 0, 1, 0, 0)");
  await navToggle.click();
  await expect(navToggle).toHaveAccessibleName("Show Sidenav");
  await page.reload();
  await expect(page.locator('[data-workbench-panel="main"]').getByRole("tab", { selected: true })).toBeVisible();
  await expect(navToggle).toHaveAccessibleName("Show Sidenav");
  await expect(navToggle.locator(".chakra-icon")).toHaveCSS("transform", "matrix(-1, 0, 0, 1, 0, 0)");
  await page.keyboard.press("Alt+Shift+E");
  await page.getByRole("button", { name: "Hide Bottom Panel", exact: true }).click();
  await expect(page.locator('[data-workbench-panel="side"]:visible')).toHaveCount(0);
  await expect(page.locator('[data-workbench-panel="secondary"]:visible')).toHaveCount(0);
  const main = page.locator('[data-workbench-panel="main"]');
  await expect(page.locator('[data-workbench-region="nav"]')).not.toHaveAttribute("data-panel-draggable");
  const tab = main.getByRole("tab", { selected: true });
  await tab.hover();
  await main.hover();
  const closedBounds = (await main.boundingBox())!;
  await beginTabDrag(page, tab);
  await page.mouse.move(closedBounds.x + 3, closedBounds.y + closedBounds.height / 2, { steps: 6 });
  await expect(page.locator("[data-workbench-edge-hit]")).toHaveCount(0);
  await expect(page.locator("[data-workbench-edge-drop]")).toHaveCount(0);
  await expect.poll(() => main.boundingBox()).toEqual(closedBounds);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(tab).toBeVisible();
  // Explicit moves can reveal a closed panel. Auxiliary tabs still exercise closed-edge insertion.
  await tab.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Move to Secondary", exact: true }).click();
  const bottomHeader = page.locator('[data-workbench-panel-header="secondary"]');
  const terminalId = await bottomHeader
    .getByRole("tab", { selected: true })
    .locator("xpath=ancestor::*[@data-workbench-tab]")
    .getAttribute("data-workbench-tab");
  expect(terminalId).toBeTruthy();
  const terminal = page.locator(`[data-workbench-tab=${JSON.stringify(terminalId)}]`).getByRole("tab");
  const others = bottomHeader
    .locator(`[data-workbench-tab]:not([data-workbench-tab=${JSON.stringify(terminalId)}])`)
    .getByRole("tab");
  for (let remaining = await others.count(); remaining > 0; remaining--) {
    await others.first().click({ button: "right" });
    await page.getByRole("menuitem", { name: "Close tab", exact: true }).click();
    await expect(others).toHaveCount(remaining - 1);
  }
  for (const [region, positions, position] of [
    ["side", ["left", "right"], "right"],
    ["secondary", ["top", "bottom"], "bottom"],
  ] as const) {
    const bounds = (await main.boundingBox())!;
    const frame = (await page.locator(`[data-workbench-panel-drop-frame="${region}"]`).boundingBox())!;
    await beginTabDrag(page, terminal);
    for (const edge of positions) {
      await page.locator(`[data-workbench-edge-hit="${region}"][data-workbench-edge-position="${edge}"]`).hover();
      const target = page.locator(`[data-workbench-edge-drop="${region}"]`);
      await expect(target).toBeVisible();
      await expect(target).toHaveAttribute("data-workbench-edge-position", edge);
      await expect(page.locator("[data-workbench-edge-drop], [data-workbench-tab-drop][data-drop-active]")).toHaveCount(
        1,
      );
      await expect.poll(() => marksEdge(target, main, edge, bounds, frame)).toBe(true);
    }
    await page.keyboard.press("Escape");
    await page.mouse.up();
    await expect(page.locator("[data-workbench-edge-drop]")).toHaveCount(0);
    await expect.poll(() => main.boundingBox()).toEqual(bounds);
    await beginTabDrag(page, terminal);
    await page.locator(`[data-workbench-edge-hit="${region}"][data-workbench-edge-position="${position}"]`).hover();
    await page.mouse.up();
    const moved = page.locator(`[data-workbench-panel="${region}"]:visible`);
    await expect(moved.getByRole("tab", { selected: true })).toBeVisible();
    await expect
      .poll(async () => {
        const panel = (await moved.boundingBox())!;
        const content = (await main.boundingBox())!;
        return region === "side" ? panel.x > content.x : panel.y > content.y;
      })
      .toBe(true);
    await verifyLastTabPanelMove(page, region, region === "side" ? "left" : "top");
  }
  await page.reload();
  const bottom = page.locator('[data-workbench-panel="secondary"]:visible');
  await expect(bottom.getByRole("tab", { selected: true })).toBeVisible();
  // The closed fixture view stays closed after reload; its card can reopen it.
  await expect(main.getByRole("tab")).toHaveCount(0);
  await expect(
    main.getByRole("group", { name: "Available tabs" }).getByRole("button", { name: "Menu content", exact: true }),
  ).toBeVisible();
  await expect.poll(async () => (await bottom.boundingBox())!.y < (await main.boundingBox())!.y).toBe(true);
};

type PanelBounds = { x: number; y: number; width: number; height: number };
type PanelEdge = "left" | "right" | "top" | "bottom";

const isInside = (content: PanelBounds, bounds: PanelBounds) =>
  content.x >= bounds.x - 0.5 &&
  content.y >= bounds.y - 0.5 &&
  content.x + content.width <= bounds.x + bounds.width + 0.5 &&
  content.y + content.height <= bounds.y + bounds.height + 0.5;

const isSamePlace = (first: PanelBounds, second: PanelBounds) =>
  (["x", "y", "width", "height"] as const).every((side) => Math.abs(first[side] - second[side]) <= 2);

/** The marked area sits at its edge of the frame, and the layout below it has not moved. */
const marksEdge = async (
  target: Locator,
  main: Locator,
  edge: PanelEdge,
  bounds: PanelBounds,
  frame: PanelBounds,
  moving?: { panel: Locator; origin: PanelBounds },
) => {
  const slot = await target.boundingBox();
  const content = await main.boundingBox();
  if (!slot || !content || !isSamePlace(content, bounds)) return false;
  const end = (area: PanelBounds) =>
    ({ left: area.x, right: area.x + area.width, top: area.y, bottom: area.y + area.height })[edge];
  if (!isInside(slot, frame) || Math.abs(end(slot) - end(frame)) > 2) return false;
  if (!moving) return true;
  const origin = await moving.panel.boundingBox();
  return origin !== null && isSamePlace(origin, moving.origin);
};

const beginTabDrag = async (page: Page, tab: Locator) => {
  await tab.hover();
  const source = (await tab.boundingBox())!;
  await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
  await page.mouse.down();
  await page.mouse.move(source.x + source.width / 2 + 12, source.y + source.height / 2, { steps: 3 });
  await expect(tab.locator("xpath=ancestor::*[@data-workbench-tab]")).toHaveCSS("opacity", "0");
  await expect(page.locator("[data-drag-image]")).toBeVisible();
};

const verifyLastTabPanelMove = async (page: Page, region: string, position: "left" | "right" | "top" | "bottom") => {
  const panel = page.locator(`[data-workbench-panel="${region}"]:visible`);
  const tab = panel.getByRole("tab", { selected: true });
  // Earlier checks leave a session in Bottom. Close it through its tab menu
  // only after the existing destination-content checks have completed.
  const others = panel.getByRole("tab", { selected: false });
  for (let remaining = await others.count(); remaining > 0; remaining--) {
    await others.first().focus();
    await page.keyboard.press("Shift+F10");
    await page.getByRole("menuitem", { name: "Close tab", exact: true }).click();
    await expect(others).toHaveCount(remaining - 1);
  }
  await expect(panel.getByRole("tab")).toHaveCount(1);
  const main = page.locator('[data-workbench-panel="main"]');
  await main.hover();
  await tab.hover();
  const before = (await panel.boundingBox())!;
  const bounds = (await main.boundingBox())!;
  const frame = (await page.locator(`[data-workbench-panel-drop-frame="${region}"]`).boundingBox())!;
  const moving = { panel, origin: before };
  const hit = page.locator(`[data-workbench-edge-hit="${region}"]`);
  for (const cancel of [true, false]) {
    await tab.hover();
    const source = (await tab.boundingBox())!;
    await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
    await page.mouse.down();
    await page.mouse.move(source.x + source.width / 2 + 12, source.y + source.height / 2, { steps: 3 });
    await expect(hit).toHaveCount(1);
    await expect(hit).toHaveAttribute("data-workbench-edge-position", position);
    await hit.hover();
    await expect(page.locator("[data-workbench-edge-drop], [data-workbench-tab-drop][data-drop-active]")).toHaveCount(
      1,
    );
    const target = page.locator(`[data-workbench-edge-drop="${region}"]`);
    await expect
      .poll(() => marksEdge(target, main, position, bounds, frame, moving), {
        message: `Last-tab outline marks its place before ${cancel ? "cancelling" : "dropping"} ${region} at ${position}`,
      })
      .toBe(true);
    if (cancel) await page.keyboard.press("Escape");
    await page.mouse.up();
    if (cancel) await expect.poll(() => panel.boundingBox()).toEqual(before);
  }
  await expect(tab).toBeVisible();
  const axis = region === "side" ? "x" : "y";
  await expect.poll(async () => (await panel.boundingBox())![axis] < (await main.boundingBox())![axis]).toBe(true);
};
