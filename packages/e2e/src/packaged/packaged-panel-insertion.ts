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
    await expect(page.locator(`[data-workbench-edge-hit="panel-${edge}"]`)).toBeVisible();
    await expect(page.locator('[data-workbench-edge-hit^="panel-"]')).toHaveCount(1);
    // Edges reserve no space until targeted.
    await expect(page.locator("[data-workbench-edge-drop]")).toHaveCount(0);
    // A short drag reveals destinations while the original split stays attached.
    await expect.poll(() => main.boundingBox()).toEqual(original);
    await page.mouse.move(source.x + 31, source.y + source.height / 2, { steps: 3 });
    // While undocked, the neighbor fills the vacated slot under the moving panel.
    await expect
      .poll(async () => {
        const current = (await main.boundingBox())!;
        return region === "side" ? current.width > original.width : current.height > original.height;
      })
      .toBe(true);
    const content = (await main.boundingBox())!;
    await page.mouse.move(original.x + original.width / 3, original.y + original.height / 3, { steps: 6 });
    // The live panel itself becomes the translucent preview at its destination.
    const panel = page.locator(`[data-workbench-panel="${region}"]:visible`);
    await expect(header).toHaveAttribute("data-panel-dragging", "true");
    await expect
      .poll(async () => {
        const moved = await panel.boundingBox();
        const shifted = await main.boundingBox();
        if (!moved || !shifted) return false;
        return region === "side"
          ? moved.x + moved.width <= shifted.x && shifted.x > content.x
          : moved.y + moved.height <= shifted.y && shifted.y > content.y;
      })
      .toBe(true);
    await expect(page.locator("[data-workbench-edge-drop]")).toHaveCount(0);
    const placeholder = page.locator("[data-drop-placeholder]");
    await expect(placeholder).toHaveCSS("opacity", "0.5");
    await page.mouse.up();
    await expect(placeholder).toHaveCount(0);
    await expect
      .poll(async () => {
        const moved = (await page.locator(`[data-workbench-panel="${region}"]:visible`).boundingBox())!;
        const content = (await main.boundingBox())!;
        return region === "side" ? moved.x < content.x : moved.y < content.y;
      })
      .toBe(true);
  }
  const mainDragHeader = main.locator('[data-workbench-panel-drag="main"]');
  await expect(mainDragHeader).toBeVisible();
  const source = (await mainDragHeader.boundingBox())!;
  await expect(mainDragHeader).toHaveCSS("cursor", "grab");
  await page.mouse.move(source.x + 3, source.y + source.height / 2);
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
    await expect(page.getByRole("menuitem", { name: /^Move panel to / })).toHaveCount(1);
    await expect(
      page.getByRole("menuitem", { name: `Move panel to the ${region === "side" ? "right" : "bottom"}`, exact: true }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
  }
  await verifyNearbyTabTargets(page);
};

const verifyNearbyTabTargets = async (page: Page) => {
  const nav = page.locator('[data-workbench-panel-drag="sidenav"]');
  await nav.focus();
  await nav.press("Shift+F10");
  await page.getByRole("menuitem", { name: "Move panel to the right", exact: true }).click();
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
    await beginTabDrag(page, terminal);
    for (const edge of positions) {
      await page.locator(`[data-workbench-edge-hit="${region}"][data-workbench-edge-position="${edge}"]`).hover();
      const target = page.locator(`[data-workbench-edge-drop="${region}"]`);
      await expect(target).toBeVisible();
      await expect(target).toHaveAttribute("data-workbench-edge-position", edge);
      await expect(page.locator("[data-workbench-edge-drop], [data-workbench-tab-drop][data-drop-active]")).toHaveCount(
        1,
      );
      // The preview grows in, so check its placement once Main has moved aside.
      await expect.poll(() => previewBesideMain(target, main, edge, bounds)).toBe(true);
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

const isBeside = (first: PanelBounds, second: PanelBounds, edge: PanelEdge) =>
  ({
    left: first.x + first.width <= second.x + 0.5,
    right: second.x + second.width <= first.x + 0.5,
    top: first.y + first.height <= second.y + 0.5,
    bottom: second.y + second.height <= first.y + 0.5,
  })[edge];

const isInside = (content: PanelBounds, bounds: PanelBounds) =>
  content.x >= bounds.x - 0.5 &&
  content.y >= bounds.y - 0.5 &&
  content.x + content.width <= bounds.x + bounds.width + 0.5 &&
  content.y + content.height <= bounds.y + bounds.height + 0.5;

const previewBesideMain = async (
  target: Locator,
  main: Locator,
  edge: PanelEdge,
  bounds: PanelBounds,
  moving?: { panel: Locator; frame: PanelBounds },
) => {
  const slot = await target.boundingBox();
  const content = await main.boundingBox();
  if (!slot || !content) return false;
  const vertical = edge === "left" || edge === "right";
  const shrunk = vertical ? content.width < bounds.width : content.height < bounds.height;
  if (!isBeside(slot, content, edge) || !shrunk || !isInside(content, moving?.frame ?? bounds)) return false;
  if (!moving) return true;

  // The original panel can shrink to preserve Main's minimum size while the preview is visible.
  const origin = await moving.panel.boundingBox();
  return (
    origin !== null && isBeside(content, origin, edge) && isInside(origin, moving.frame) && isInside(slot, moving.frame)
  );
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
  const frame = page.locator(`[data-workbench-panel-drop-frame="${region}"]`);
  const moving = { panel, frame: (await frame.boundingBox())! };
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
      .poll(() => previewBesideMain(target, main, position, bounds, moving), {
        message: `Last-tab preview moves Main aside before ${cancel ? "cancelling" : "dropping"} ${region} at ${position}`,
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
