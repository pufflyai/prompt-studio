import { expect, type Locator, type Page, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

import { openWorkbenchNotes, workbench } from "./open-workbench-notes";

const showcase = (name: string) =>
  `packages/ui-core/examples/gallery/showcases/${name.toLowerCase()}.canvas.tsx#${name}`;

const openTrayMenu = async (page: Page, tray: Locator) => {
  const box = (await tray.boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.8, box.y + box.height / 2, { button: "right" });
};

test("docked panels move during the drag and Escape restores the original arrangement", async ({ page }) => {
  const frame = await openWorkbenchNotes(page);
  const side = frame.getByRole("region", { name: "Side panel", exact: true });
  const main = frame.getByRole("region", { name: "Main panel", exact: true });
  const draft = side.getByRole("textbox", { name: "Message", exact: true });
  const grip = frame.getByRole("button", { name: "Move Side panel", exact: true });
  const boundary = frame.locator('[data-dock-boundary="side"]');
  const begin = async (target: Locator, fraction: number, edge: "left" | "right") => {
    const source = (await target.boundingBox())!;
    const layout = (await boundary.boundingBox())!;
    const y = source.y + source.height / 2;
    const x = edge === "left" ? layout.x + 8 : layout.x + layout.width - 8;
    await page.mouse.move(source.x + source.width * fraction, y);
    await page.mouse.down();
    await page.mouse.move(x, y, { steps: 10 });
  };
  const rect = (el: Locator) => el.evaluate((e) => e.getBoundingClientRect().toJSON());
  const sideIsLeft = async () => (await rect(side)).right <= (await rect(main)).left;
  await draft.fill("Keep this draft");
  await begin(grip, 0.5, "left");
  await expect.poll(sideIsLeft).toBe(true);
  await expect(draft).toHaveValue("Keep this draft");
  await page.mouse.up();
  await expect.poll(sideIsLeft).toBe(true);

  await begin(side.locator("[data-tab-tray]"), 0.8, "right");
  await expect.poll(sideIsLeft).toBe(false);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect.poll(sideIsLeft).toBe(true);
  await expect(draft).toHaveValue("Keep this draft");
});

test("a docked Side panel previews floating and re-docking in one gesture", async ({ page }) => {
  const frame = await openWorkbenchNotes(page);
  const grip = frame.getByRole("button", { name: "Move Side panel", exact: true });
  const side = frame.getByRole("region", { name: "Side panel", exact: true });
  const main = frame.getByRole("region", { name: "Main panel", exact: true });
  const draft = side.getByRole("textbox", { name: "Message", exact: true });
  await draft.fill("Preview stays live");
  const gripBox = (await grip.boundingBox())!;
  const layout = (await frame.locator('[data-dock-boundary="side"]').boundingBox())!;
  const y = layout.y + layout.height / 2;
  await page.mouse.move(gripBox.x + gripBox.width / 2, gripBox.y + gripBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(layout.x + layout.width / 2, y, { steps: 10 });
  const floating = frame.locator("[data-floating-panel]");
  await expect(floating.getByRole("textbox", { name: "Message", exact: true })).toHaveValue("Preview stays live");
  await page.mouse.move(layout.x + 8, y, { steps: 10 });
  await expect(floating).toHaveCount(0);
  await expect.poll(async () => (await side.boundingBox())!.x < (await main.boundingBox())!.x).toBe(true);
  await page.mouse.up();
  await expect(draft).toHaveValue("Preview stays live");
});

test("keyboard docking and floating preserve the live Side panel", async ({ page }) => {
  const frame = await openWorkbenchNotes(page);
  const grip = frame.getByRole("button", { name: "Move Side panel", exact: true });
  const draft = frame.getByRole("textbox", { name: "Message", exact: true });
  await draft.fill("Ready for review");
  await grip.press("Space");
  await grip.press("f");
  await expect(frame.locator("[data-floating-panel]")).toBeVisible();
  await grip.press("Enter");
  await expect(
    frame.locator("[data-floating-panel]").getByRole("textbox", { name: "Message", exact: true }),
  ).toHaveValue("Ready for review");
  await expect(grip).toBeFocused();
  const floating = frame.locator("[data-floating-panel]");
  const width = await floating.evaluate((node) => node.clientWidth);
  await floating.getByRole("button", { name: "Resize floating Side panel" }).press("Shift+ArrowLeft");
  await expect.poll(() => floating.evaluate((node) => node.clientWidth)).toBe(width + 32);
  await grip.press("Space");
  await grip.press("ArrowRight");
  await grip.press("Enter");
  await expect(frame.locator("[data-floating-panel]")).toHaveCount(0);
  await expect(draft).toHaveValue("Ready for review");
  await expect(frame.getByRole("separator", { name: "Resize Side panel" })).toBeVisible();
});

test("keyboard placement previews the Bottom panel above Main and restores it on Escape", async ({ page }) => {
  const frame = await openWorkbenchNotes(page);
  await frame.getByRole("button", { name: "Show Bottom panel", exact: true }).click();
  const bottom = frame.getByRole("region", { name: "Bottom panel", exact: true });
  const main = frame.getByRole("region", { name: "Main panel", exact: true });
  const grip = frame.getByRole("button", { name: "Move Bottom panel", exact: true });
  const isAbove = async () => (await bottom.boundingBox())!.y < (await main.boundingBox())!.y;
  await grip.press("Space");
  await grip.press("ArrowUp");
  await expect.poll(isAbove).toBe(true);
  await expect(bottom.getByRole("tab", { name: "Output", selected: true })).toBeVisible();
  await grip.press("Escape");
  await expect.poll(isAbove).toBe(false);
  await expect(grip).toBeFocused();
});

test("the project navigation header previews a panel move without activating its controls", async ({ page }) => {
  const frame = await openCanvasPreview(page, workbench);
  const nav = frame.getByRole("navigation", { name: "Project navigation" });
  const main = frame.getByRole("region", { name: "Main panel", exact: true });
  const header = (await nav.locator("header").boundingBox())!;
  const workspace = (await frame.locator("[data-workbench-dock-layout]").boundingBox())!;
  const navOnRight = async () => (await nav.boundingBox())!.x > (await main.boundingBox())!.x;
  await page.mouse.move(header.x + 2, header.y + 2);
  await page.mouse.down();
  await page.mouse.move(workspace.x + workspace.width - 8, workspace.y + workspace.height / 2, { steps: 10 });
  await expect.poll(navOnRight).toBe(true);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect.poll(navOnRight).toBe(false);
  await expect(frame.getByRole("dialog")).toHaveCount(0);
});

test("docks on the same edge share one resize handle when a panel is closed", async ({ page }) => {
  const frame = await openWorkbenchNotes(page);
  const side = frame.getByRole("region", { name: "Side panel", exact: true });
  const sideHandle = frame.getByRole("separator", { name: "Resize Side panel", exact: true });
  const nav = frame.getByRole("navigation", { name: "Project navigation" });
  const navHandle = frame.getByRole("separator", { name: "Resize navigation", exact: true });
  await sideHandle.press("Enter");
  await expect(side).toBeHidden();
  await expect(sideHandle).toBeVisible();

  const header = (await nav.locator("header").boundingBox())!;
  const workspace = (await frame.locator("[data-workbench-dock-layout]").boundingBox())!;
  await page.mouse.move(header.x + 2, header.y + 2);
  await page.mouse.down();
  await page.mouse.move(workspace.x + workspace.width - 8, workspace.y + workspace.height / 2, { steps: 10 });
  await expect(navHandle).toBeVisible();
  await expect(sideHandle).toBeHidden();
  await page.mouse.up();
  await expect(sideHandle).toBeHidden();

  const originalWidth = (await nav.boundingBox())!.width;
  await navHandle.press("ArrowLeft");
  await expect.poll(async () => (await nav.boundingBox())!.width).toBeGreaterThan(originalWidth);
  await frame.getByRole("button", { name: "Show Side panel", exact: true }).click();
  await expect(side).toBeVisible();
  await expect(sideHandle).toBeVisible();
  await expect(navHandle).toBeVisible();
  expect((await sideHandle.boundingBox())!.x).toBeLessThan((await side.boundingBox())!.x);
  expect((await navHandle.boundingBox())!.x).toBeGreaterThan((await side.boundingBox())!.x);

  await navHandle.press("Enter");
  await expect(nav).toBeHidden();
  await expect(sideHandle).toBeVisible();
  await sideHandle.press("Enter");
  await expect(side).toBeHidden();
  await expect(navHandle).toBeVisible();
  await expect(sideHandle).toBeHidden();
  await navHandle.press("Enter");
  await expect(nav).toBeVisible();

  const canvas = page.frameLocator("[data-verification-host]").locator(`[data-canvas-item="${workbench}"] iframe`);
  await canvas.evaluate((el) => el.style.setProperty("width", "720px", "important"));
  await expect(navHandle).toHaveAttribute("aria-orientation", "horizontal");
  await expect(sideHandle).toBeHidden();
  await expect(frame.getByRole("separator", { name: "Resize Bottom panel", exact: true })).toBeHidden();
});

test("Marmalade moves Main and the tool rail using their Workbench headers", async ({ page }) => {
  const frame = await openCanvasPreview(page, showcase("Marmalade"));
  const main = frame.getByRole("region", { name: "Drawing document", exact: true });
  const inspector = frame.getByRole("region", { name: "Inspector", exact: true });
  const rail = frame.getByRole("navigation", { name: "Drawing tools", exact: true });
  const dragRight = async (header: Locator) => {
    const source = (await header.boundingBox())!;
    const workspace = (await frame.locator("[data-workbench-dock-layout]").boundingBox())!;
    await page.mouse.move(source.x + source.width * 0.8, source.y + source.height / 2);
    await page.mouse.down();
    await page.mouse.move(workspace.x + workspace.width - 8, workspace.y + workspace.height / 2, { steps: 10 });
  };
  const mainOnRight = async () => (await main.boundingBox())!.x > (await inspector.boundingBox())!.x;
  await dragRight(main.locator("[data-panel-handle]"));
  await expect.poll(mainOnRight).toBe(true);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect.poll(mainOnRight).toBe(false);
  await dragRight(main.locator("[data-panel-handle]"));
  await page.mouse.up();
  await expect.poll(mainOnRight).toBe(true);
  await expect(main.getByRole("button", { name: "Canvas layer: Title", exact: true })).toBeVisible();
  await dragRight(rail.locator("[data-panel-handle]"));
  const railOnRight = async () => (await rail.boundingBox())!.x > (await main.boundingBox())!.x;
  await expect.poll(railOnRight).toBe(true);
  await page.mouse.up();
  await expect.poll(railOnRight).toBe(true);
});

test("Marmalade Settings opens from navigation and keeps the selected layer in Main", async ({ page }) => {
  const frame = await openCanvasPreview(page, showcase("Marmalade"));
  const settings = frame.getByRole("navigation", { name: "Drawing tools" }).getByRole("button", { name: "Settings" });
  await settings.press("Enter");
  const dialog = frame.getByRole("dialog", { name: "Settings", exact: true });
  await expect(dialog).toBeVisible();
  const offset = await dialog.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return Math.hypot(rect.left + rect.width / 2 - innerWidth / 2, rect.top + rect.height / 2 - innerHeight / 2);
  });
  expect(offset).toBeLessThan(1);
  await dialog.getByRole("switch", { name: "Show inspector" }).click();
  await dialog.getByRole("button", { name: "Close settings" }).press("Escape");
  await expect(dialog).toBeHidden();
  await expect(settings).toBeFocused();
  await expect(frame.getByRole("region", { name: "Inspector", exact: true })).toBeHidden();
  await expect(frame.getByRole("button", { name: "Canvas layer: Title", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("Boombox plays the selected track in its fixed player", async ({ page }) => {
  const frame = await openCanvasPreview(page, showcase("Boombox"));
  const app = frame.locator("[data-core-workbench]");
  await expect(app.getByRole("navigation", { name: "Library", exact: true })).toHaveCSS(
    "background-color",
    "rgba(0, 0, 0, 0)",
  );
  const details = app.getByRole("region", { name: "Song details" });
  await expect(details.getByRole("heading", { name: "Soft Focus" })).toBeVisible();
  await expect(app.locator('[data-dock-region="side"] [data-panel-handle]')).toHaveCount(0);
  await expect(app.getByRole("button", { name: /fullscreen|hide side panel|move side panel/i })).toHaveCount(0);
  await app.getByRole("button", { name: /Play Paper Moon/ }).click();
  const player = app.locator('[data-dock-region="bottom"]');
  await expect(player).toContainText("Paper Moon");
  await expect(details).toContainText("Mira Vale");
  await expect(details).toContainText("4:08");
  await player.getByRole("button", { name: "Next track" }).click();
  await expect(details.getByRole("heading", { name: "Afterimage" })).toBeVisible();
  await player.getByRole("button", { name: "Pause", exact: true }).click();
  await expect(player.getByRole("button", { name: "Play", exact: true })).toBeVisible();
  await details.getByRole("button", { name: "Queue this track" }).click();
  await app.getByRole("button", { name: /Play Soft Focus/ }).click();
  await player.getByRole("button", { name: "Next track" }).click();
  await expect(details.getByRole("heading", { name: "Afterimage" })).toBeVisible();
  await app.getByRole("button", { name: "Liked songs" }).click();
  await expect(app.getByRole("button", { name: /Play Paper Moon/ })).toBeVisible();
  await expect(app.getByRole("button", { name: /Play Afterimage/ })).toHaveCount(0);
});

test("Scribble filters notebooks and opens notes in the editor", async ({ page }) => {
  const frame = await openCanvasPreview(page, showcase("Scribble"));
  const app = frame.locator("[data-core-workbench]");
  await app.getByRole("navigation", { name: "Linked notes" }).getByRole("button", { name: "Field notes" }).click();
  await expect(app.getByRole("treeitem", { name: "Field notes", exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(app.getByRole("heading", { name: "Field notes", exact: true })).toBeVisible();
  await expect(app.getByRole("tab", { name: "Field notes", exact: true })).toHaveAttribute("aria-selected", "true");
  const search = app.getByRole("searchbox", { name: "Find a note" });
  await search.fill("field");
  await expect(app.getByRole("treeitem", { name: "Field notes", exact: true })).toBeVisible();
  await expect(app.getByRole("treeitem", { name: "North star", exact: true })).toHaveCount(0);
  await app.getByRole("button", { name: "Clear search", exact: true }).click();
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("");
  await expect(app.getByRole("treeitem", { name: "North star", exact: true })).toBeVisible();
});

test("Pigeon opens a message in Side and composes in an overlay", async ({ page }) => {
  const frame = await openCanvasPreview(page, showcase("Pigeon"));
  const app = frame.locator("[data-core-workbench]");
  const search = app.getByRole("searchbox", { name: "Search mail" });
  await search.fill("green again");
  await expect(app.getByRole("button", { name: /^Open message:/ })).toHaveCount(1);
  await app.getByRole("button", { name: "Open message: Main is green again" }).click();
  await expect(app.locator('[data-dock-region="side"]')).toContainText("Main is green again");
  await search.press("Escape");
  await expect(search).toHaveValue("");
  await app.getByRole("button", { name: "Compose", exact: true }).click();
  const composer = frame.getByRole("dialog");
  await composer.getByRole("textbox", { name: "Subject" }).fill("Studio update");
  await composer.getByRole("button", { name: "Close composer" }).click();
  await expect(composer).toHaveCount(0);
  await app.getByRole("button", { name: "Compose", exact: true }).click();
  await expect(composer.getByRole("textbox", { name: "Subject" })).toHaveValue("Studio update");
  await composer.getByLabel("To", { exact: true }).fill("maya@example.com");
  await composer.getByLabel("Message", { exact: true }).fill("Ready to review the next build.");
  await composer.getByRole("button", { name: "Send message" }).click();
  await expect(app.getByRole("heading", { name: "Sent", exact: true })).toBeVisible();
  await expect(app.getByRole("region", { name: "Reading pane" })).toContainText("Ready to review the next build.");
});

test("Zipline opens a board issue and changes its status in the inspector", async ({ page }) => {
  const frame = await openCanvasPreview(page, showcase("Zipline"));
  const app = frame.locator("[data-core-workbench]");
  await app.getByRole("button", { name: "Polish command menu transitions", exact: true }).click();
  const side = app.locator('[data-dock-region="side"]');
  await expect(side).toContainText("Polish command menu transitions");
  await side.getByRole("combobox", { name: "Issue status" }).click();
  await frame.getByRole("option", { name: "Done", exact: true }).click();
  await expect(
    app
      .getByRole("region", { name: "Done", exact: true })
      .getByRole("button", { name: "Polish command menu transitions", exact: true }),
  ).toBeVisible();
  await side.getByRole("textbox", { name: "Comment" }).fill("Ready for release");
  await side.getByRole("button", { name: "Post comment" }).click();
  await expect(side).toContainText("Ready for release");
  await app.getByRole("tab", { name: "Dashboard" }).click();
  await expect(app.getByRole("region", { name: "Release progress" })).toContainText("3 of 7 complete");
  await app.getByRole("tab", { name: "Issues", exact: true }).click();
  await app.getByRole("button", { name: "Display" }).click();
  await frame.getByRole("combobox", { name: "Layout" }).click();
  await frame.getByRole("option", { name: "List", exact: true }).click();
  await page.keyboard.press("Escape");
  const list = app.getByRole("region", { name: "Grouped task list" });
  await expect(list).toContainText("Polish command menu transitions");
  await app.getByRole("button", { name: "New issue" }).click();
  const dialog = frame.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "Title" }).fill("Check the release candidate");
  await dialog.getByRole("button", { name: "Create issue" }).click();
  await app.getByRole("button", { name: "Filter", exact: true }).click();
  await frame.getByRole("textbox", { name: "Filter properties and values" }).fill("Ari Park");
  await frame.getByRole("button", { name: "Ari Park", exact: true }).click();
  await page.keyboard.press("Escape");
  await app.getByRole("button", { name: "Find issue" }).click();
  await app.getByRole("textbox", { name: "Find issue" }).fill("release candidate");
  await expect(list).toContainText("Check the release candidate");
  await expect(list).not.toContainText("Polish command menu transitions");
  await app.getByRole("tab", { name: "Dashboard" }).click();
  await expect(app.getByRole("region", { name: "Release progress" })).toContainText("0 of 1 complete");
  await app.getByRole("textbox", { name: "Find issue" }).fill("unmatched title");
  await app.getByRole("button", { name: "Clear search and filters" }).click();
  await expect(app.getByRole("region", { name: "Release progress" })).toContainText("3 of 8 complete");
});

test("Kiln selects an object and changes the timeline frame", async ({ page }) => {
  const frame = await openCanvasPreview(page, showcase("Kiln"));
  const app = frame.locator("[data-core-workbench]");
  const side = app.locator('[data-dock-region="side"]');
  await side.getByRole("button", { name: "Sphere", exact: true }).click();
  await expect(side.getByRole("spinbutton", { name: "Sphere position X" })).toBeVisible();
  const timeline = app.locator('[data-dock-region="bottom"]');
  await timeline.getByRole("button", { name: "First frame" }).click();
  await expect(timeline).toContainText("Frame 1 / 120");
  await timeline.getByRole("button", { name: "Sphere keyframe 60" }).click();
  const height = side.getByRole("spinbutton", { name: "Sphere position Y" });
  await expect(height).toHaveValue("1.9");
  await height.fill("2.5");
  await timeline.getByRole("button", { name: "First frame" }).click();
  await expect(height).toHaveValue("0.93");
  await timeline.getByRole("button", { name: "Sphere keyframe 60" }).click();
  await expect(height).toHaveValue("2.5");
});

test("Boombox keeps its selected track when the Canvas theme changes", async ({ page }) => {
  const frame = await openCanvasPreview(page, showcase("Boombox"));
  const app = frame.locator("[data-core-workbench]");
  const surface = frame.locator("[data-pstdio-theme]").filter({ has: app }).last();
  await expect(surface).toHaveCSS("color-scheme", "dark");
  await app.getByRole("button", { name: /Play Paper Moon/ }).click();
  const shell = page.frameLocator("[data-verification-host]");
  const theme = shell.getByRole("button", { name: "Theme for Boombox", exact: true });
  await theme.click();
  await shell.getByRole("menuitem", { name: "Prompt Light", exact: true }).click();
  await expect(surface).toHaveCSS("color-scheme", "light");
  await theme.click();
  await shell.getByRole("menuitem", { name: "showcase.boombox", exact: true }).click();
  await expect(surface).toHaveCSS("color-scheme", "dark");
  await expect(app.locator('[data-dock-region="bottom"]')).toContainText("Paper Moon");
});

test("Default workspace opens its Side panel from the bubble, snaps, moves freely and reattaches", async ({ page }) => {
  const frame = await openWorkbenchNotes(page);
  const navigation = frame.getByRole("navigation", { name: "Project navigation" });
  await expect(navigation.getByRole("button", { name: "Search", exact: true })).toBeVisible();
  const header = frame.locator('[data-workbench-pane="main"] > [data-panel-handle]');
  await expect(header.getByRole("button", { name: "Browse resources" })).toHaveCount(0);
  await expect(header.getByRole("button", { name: "Add panel" })).toHaveCount(0);
  await expect(frame.getByRole("separator", { name: "Resize Side panel" }).locator("[data-part=grip]")).toBeVisible();
  const draft = frame.getByRole("textbox", { name: "Message", exact: true });
  await draft.fill("Keep the review draft");
  const side = frame.getByRole("region", { name: "Side panel", exact: true });
  await openTrayMenu(page, side.locator("[data-tab-tray]"));
  await frame.getByRole("menuitem", { name: "Dock left", exact: true }).click();
  await frame.getByRole("button", { name: "Hide Side panel" }).click();
  const bubble = frame.getByRole("button", { name: "Open Side panel", exact: true });
  await bubble.press("Alt+Shift+ArrowLeft");
  await expect(bubble).toHaveAttribute("data-alignment", "center");
  await bubble.click();
  const panel = frame.locator("[data-floating-panel]");
  await expect(panel).toHaveAttribute("data-alignment", "center");
  for (const corner of ["left", "right"]) {
    const handle = panel.getByRole("button", { name: `Resize floating Side panel from top ${corner}` });
    await handle.hover();
    const marker = await handle.evaluate((node) => {
      const css = getComputedStyle(node, "::before");
      return [
        css.opacity,
        css.borderTopWidth,
        node.dataset.resizeCorner === "left" ? css.borderLeftWidth : css.borderRightWidth,
      ];
    });
    expect(marker).toEqual(["1", "2px", "2px"]);
  }
  const options = panel.locator("[data-tab-tray]");
  await openTrayMenu(page, options);
  await frame.getByRole("menuitem", { name: "Move freely", exact: true }).click();
  const start = (await panel.boundingBox())!;
  const tray = (await options.boundingBox())!;
  const attach = panel.getByRole("button", { name: "Reattach Side panel", exact: true });
  const attachBox = (await attach.boundingBox())!;
  expect(attachBox.y).toBeGreaterThanOrEqual(tray.y);
  expect(attachBox.y + attachBox.height).toBeLessThanOrEqual(tray.y + tray.height);
  const x = tray.x + tray.width * 0.6;
  const y = tray.y + tray.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 70, y - 45, { steps: 6 });
  await page.mouse.up();
  const end = (await panel.boundingBox())!;
  expect(end.x).toBeLessThan(start.x - 45);
  expect(end.y).toBeLessThan(start.y - 20);
  await panel.getByRole("group", { name: "Side panel header" }).press("Tab");
  await expect(attach).toBeFocused();
  await expect(frame.getByRole("tooltip").filter({ hasText: "Reattach Side panel" })).toBeVisible();
  await attach.press("Enter");
  await expect(panel).toHaveCount(0);
  await expect(draft).toHaveValue("Keep the review draft");
  const main = frame.getByRole("region", { name: "Main panel", exact: true });
  expect((await side.boundingBox())!.x).toBeLessThan((await main.boundingBox())!.x);
  await expect(frame.getByRole("button", { name: "Move Side panel", exact: true })).toBeFocused();
});

for (const edge of ["left", "right"] as const) {
  test(`squeezing the floating Side panel attaches it on the ${edge}`, async ({ page }) => {
    const frame = await openWorkbenchNotes(page);
    const draft = frame.getByRole("textbox", { name: "Message", exact: true });
    await draft.fill("Keep this draft when attaching");
    await frame.getByRole("button", { name: "Hide Side panel" }).click();
    const bubble = frame.getByRole("button", { name: "Open Side panel", exact: true });
    if (edge === "left") {
      await bubble.press("Alt+Shift+ArrowLeft");
      await bubble.press("Alt+Shift+ArrowLeft");
    }
    await bubble.click();
    const panel = frame.locator("[data-floating-panel]");
    await expect(panel).toHaveAttribute("data-alignment", edge);
    if (edge === "right") {
      await openTrayMenu(page, panel.locator("[data-tab-tray]"));
      await frame.getByRole("menuitem", { name: "Move freely", exact: true }).click();
    }
    const corner = edge === "left" ? "right" : "left";
    const handle = panel.getByRole("button", { name: `Resize floating Side panel from top ${corner}` });
    const dragInward = async (delta: number) => {
      const box = (await handle.boundingBox())!;
      const x = box.x + box.width / 2;
      const y = box.y + box.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + (edge === "left" ? -delta : delta), y, { steps: 8 });
    };

    await dragInward(32);
    await page.mouse.up();
    await expect(panel).toBeVisible();
    await expect(panel).not.toHaveAttribute("data-attach-edge");
    const width = (await panel.boundingBox())!.width;
    const layoutWidth = await panel.evaluate((element) => element.getBoundingClientRect().width);
    const squeeze = (layoutWidth - 320 + 40) * (width / layoutWidth);
    await dragInward(squeeze);
    await expect(panel).toHaveAttribute("data-attach-edge", edge);
    await page.keyboard.press("Escape");
    await page.mouse.up();
    await expect(panel).not.toHaveAttribute("data-attach-edge");
    await expect.poll(async () => (await panel.boundingBox())!.width).toBe(width);

    await dragInward(squeeze);
    await page.mouse.up();
    await expect(panel).toHaveCount(0);
    const side = frame.getByRole("region", { name: "Side panel", exact: true });
    const main = frame.getByRole("region", { name: "Main panel", exact: true });
    const sideX = (await side.boundingBox())!.x;
    const mainX = (await main.boundingBox())!.x;
    expect(sideX < mainX).toBe(edge === "left");
    await expect(draft).toHaveValue("Keep this draft when attaching");
    await expect(frame.getByRole("button", { name: "Move Side panel", exact: true })).toBeFocused();
  });
}

test("bubble and panel drags share snap positions and Escape restores the previous placement", async ({ page }) => {
  const frame = await openWorkbenchNotes(page);
  await frame.getByRole("button", { name: "Hide Side panel" }).click();
  const bubble = frame.getByRole("button", { name: "Open Side panel", exact: true });
  const workspace = (await frame.locator("[data-core-workbench]").boundingBox())!;
  const begin = async (target: typeof bubble, fraction: number, x: number) => {
    const box = (await target.boundingBox())!;
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width * fraction, y);
    await page.mouse.down();
    await page.mouse.move(x, y, { steps: 6 });
  };
  await begin(bubble, 0.5, workspace.x + workspace.width * 0.1);
  await expect(bubble).toHaveAttribute("data-alignment", "left");
  await page.mouse.up();
  await expect(bubble).toHaveAttribute("data-alignment", "left");
  await bubble.click();
  const panel = frame.locator("[data-floating-panel]");
  await expect(panel).toHaveAttribute("data-alignment", "left");
  const handle = panel.getByRole("button", { name: "Move Side panel" });
  await begin(handle, 0.5, workspace.x + workspace.width * 0.9);
  await expect(panel).toHaveAttribute("data-alignment", "right");
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(panel).toHaveAttribute("data-alignment", "left");
  await begin(handle, 0.5, workspace.x + workspace.width * 0.9);
  await page.mouse.up();
  await expect(panel).toHaveAttribute("data-alignment", "right");
  await panel.getByRole("button", { name: "Move Side panel" }).press("Shift+F10");
  await frame.getByRole("menuitem", { name: "Close panel", exact: true }).click();
  await expect(bubble).toHaveAttribute("data-alignment", "right");
  await expect(bubble).toBeFocused();
});

test("Default workspace opens on project Home and carries a Home idea into the session composer", async ({ page }) => {
  const frame = await openCanvasPreview(page, workbench);
  const legacyToken = await frame
    .locator("html")
    .evaluate((root) => getComputedStyle(root).getPropertyValue("--chakra-colors-fg"));
  expect(legacyToken).toBe("");
  const path = frame.getByRole("navigation", { name: "Page path", exact: true });
  await expect(path.locator('[aria-current="page"]')).toHaveText("Home");
  await expect(path.getByRole("button", { name: "Home", exact: true })).toHaveCount(0);
  await expect(frame.getByRole("heading", { name: "Welcome to Prompt Studio" })).toBeVisible();
  await expect(frame.getByRole("button", { name: "Open Side panel", exact: true })).toBeVisible();
  await frame.getByRole("button", { name: "Next idea", exact: true }).click();
  await expect(frame.getByRole("article", { name: "Virtual office" })).toBeVisible();
  await frame.getByRole("tab", { name: "Show Release checklist", exact: true }).click();
  await frame.getByRole("article", { name: "Release checklist" }).getByRole("button", { name: "Build this!" }).click();
  const side = frame.getByRole("region", { name: "Side panel", exact: true });
  await expect(side.getByRole("textbox", { name: "Message", exact: true })).toHaveValue(/release checklist/);
  await expect(side.getByRole("button", { name: /^Workspace:/ })).toBeVisible();
  await side.getByRole("button", { name: "Send", exact: true }).click();
  await expect(side.getByRole("textbox", { name: "Message", exact: true })).toHaveValue("");
  await expect(
    side.getByText("Turn this project's Home extension into a release checklist.", { exact: false }).first(),
  ).toBeVisible();
});

test("Main stays available after its last tab closes while empty auxiliary panels close", async ({ page }) => {
  const frame = await openWorkbenchNotes(page);
  const tree = frame.getByRole("tree", { name: "Workspace resources" });
  const insets = (name: string) =>
    tree
      .getByRole("treeitem", { name, exact: true })
      .locator("[data-slot=tree-label]")
      .first()
      .evaluate((el) => {
        const css = getComputedStyle(el);
        return {
          start: parseFloat(css.paddingInlineStart),
          end: css.paddingInlineEnd,
        };
      });
  const parent = await insets("Notes 3"),
    child = await insets("Release notes");
  expect(child.start - parent.start).toBe(12);
  expect(child.end).toBe(parent.end);
  const side = frame.getByRole("region", { name: "Side panel", exact: true });
  const tray = side.locator("[data-tab-tray]");
  await expect(side.getByRole("button", { name: /collapse|placement|more/i })).toHaveCount(0);
  await openTrayMenu(page, tray);
  await expect(frame.getByRole("menuitem", { name: "Float Side panel" })).toBeVisible();
  await page.keyboard.press("Escape");
  await side.getByRole("tab", { name: "Review session" }).press("Delete");
  await expect(side).toBeHidden();
  const main = frame.getByRole("region", { name: "Main panel", exact: true });
  for (const title of ["Release checklist", "Release notes"])
    await main.getByRole("tab", { name: title }).press("Delete");
  await expect(main).toBeVisible();
  await expect(main.getByRole("button", { name: "Add tab to Main panel" })).toBeFocused();
  const output = frame.getByRole("button", { name: "Show Bottom panel", exact: true });
  await output.click();
  await main.locator("[data-panel-handle]").click({ button: "right" });
  await expect(frame.getByRole("menuitem", { name: /Dock/ }).first()).toBeVisible();
  await expect(frame.getByRole("menuitem", { name: "Close panel", exact: true })).toHaveCount(0);
  await page.keyboard.press("Escape");
  const bottom = frame.getByRole("region", { name: "Bottom panel", exact: true });
  await bottom.getByRole("button", { name: "Close Output", exact: true }).click();
  await expect(bottom).toBeHidden();
  await frame.getByRole("treeitem", { name: "Review activity", exact: true }).click();
  await expect(main.getByLabel("Review history")).toBeVisible();
  await expect(main.getByRole("tablist")).toHaveCount(0);
});
