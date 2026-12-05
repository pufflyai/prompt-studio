import { expect, type Locator, type Page, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

const release = "packages/ui-core/examples/gallery/workbench.canvas.tsx#Workbench";
const showcase = (name: string) =>
  `packages/ui-core/examples/gallery/showcases/${name.toLowerCase()}.canvas.tsx#${name}`;

const openTrayMenu = async (page: Page, tray: Locator) => {
  const box = (await tray.boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.8, box.y + box.height / 2, { button: "right" });
};

test("dragging an entire panel repositions its tabs together and Escape cancels a second move", async ({ page }) => {
  const frame = await openCanvasPreview(page, release);
  const side = frame.getByRole("region", { name: "Side panel", exact: true });
  const main = frame.getByRole("region", { name: "Main panel", exact: true });
  const grip = frame.getByRole("button", { name: "Move Side panel", exact: true });
  const start = async () => {
    const rect = (await grip.boundingBox())!;
    await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
    await page.mouse.down();
    await page.mouse.move(rect.x - 12, rect.y + rect.height + 8, { steps: 4 });
  };
  await side.getByRole("textbox", { name: "Message" }).fill("Keep this draft");
  await start();
  const left = frame.getByRole("button", { name: "Move side panel to left", exact: true });
  await expect(left).toBeVisible();
  const indicator = await left.evaluate((el) => {
    const marker = getComputedStyle(el, "::after");
    return [marker.width, marker.height];
  });
  expect(indicator).toEqual(["6px", "48px"]);
  const target = (await left.boundingBox())!;
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 8 });
  await expect(left).toHaveAttribute("data-active", "true");
  await page.mouse.up();
  const rect = (el: typeof side) => el.evaluate((e) => e.getBoundingClientRect().toJSON());
  expect((await rect(side)).right).toBeLessThanOrEqual((await rect(main)).left);
  await expect(side.getByRole("textbox", { name: "Message" })).toHaveValue("Keep this draft");
  const tray = (await side.locator("[data-tab-tray]").boundingBox())!;
  // The trailing space after the tab actions is a whole-panel drag handle.
  await page.mouse.move(tray.x + tray.width * 0.8, tray.y + tray.height / 2);
  await page.mouse.down();
  await page.mouse.move(tray.x + tray.width * 0.8, tray.y + tray.height + 16, { steps: 4 });
  await expect(frame.locator("[data-panel-drag-overlay]")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(frame.locator("[data-panel-drag-overlay]")).toHaveCount(0);
  expect((await rect(side)).right).toBeLessThanOrEqual((await rect(main)).left);
  const nav = frame.getByRole("navigation", { name: "Project navigation" });
  await expect(nav.getByRole("heading")).toHaveCount(0);
});

test("keyboard docking and floating preserve the live Side panel", async ({ page }) => {
  const frame = await openCanvasPreview(page, release);
  const grip = frame.getByRole("button", { name: "Move Side panel", exact: true });
  const draft = frame.getByRole("textbox", { name: "Message" });
  await draft.fill("Ready for review");
  await grip.press("Space");
  await grip.press("f");
  await grip.press("Enter");
  await expect(frame.locator("[data-floating-panel]").getByRole("textbox", { name: "Message" })).toHaveValue(
    "Ready for review",
  );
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

test("Scribble opens a page from headerless navigation into the editor", async ({ page }) => {
  const frame = await openCanvasPreview(page, showcase("Scribble"));
  const app = frame.locator("[data-core-workbench]");
  await app.getByRole("navigation", { name: "Linked notes" }).getByRole("button", { name: "Field notes" }).click();
  await expect(app.getByRole("treeitem", { name: "Field notes", exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(app.getByRole("heading", { name: "Field notes", exact: true })).toBeVisible();
  await expect(app.getByRole("tab", { name: "Field notes", exact: true })).toHaveAttribute("aria-selected", "true");
});

test("Pigeon opens a message in Side and composes in an overlay", async ({ page }) => {
  const frame = await openCanvasPreview(page, showcase("Pigeon"));
  const app = frame.locator("[data-core-workbench]");
  await app.getByRole("button", { name: "Open message: Main is green again" }).click();
  await expect(app.locator('[data-dock-region="side"]')).toContainText("Main is green again");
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
  const frame = await openCanvasPreview(page, release);
  const rail = frame.getByRole("toolbar", { name: "Default workspace actions" });
  await expect(rail.getByRole("button", { name: "Browse resources" })).toBeVisible();
  const header = frame.locator('[data-workbench-pane="main"] > [data-panel-handle]');
  await expect(header.getByRole("button", { name: "Browse resources" })).toHaveCount(0);
  await expect(header.getByRole("button", { name: "Add panel" })).toHaveCount(0);
  await expect(frame.getByRole("separator", { name: "Resize Side panel" }).locator("[data-part=grip]")).toBeVisible();
  const draft = frame.getByRole("textbox", { name: "Message", exact: true });
  await draft.fill("Keep the review draft");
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
  const tray = (await panel.locator("[data-tab-tray]").boundingBox())!;
  const start = (await panel.boundingBox())!;
  const x = tray.x + tray.width * 0.66;
  const y = tray.y + tray.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 70, y - 45, { steps: 6 });
  await page.mouse.up();
  expect(await panel.boundingBox()).toEqual(start);
  const handle = (await panel.getByRole("button", { name: "Move Side panel" }).boundingBox())!;
  const hx = handle.x + handle.width / 2;
  const hy = handle.y + handle.height / 2;
  await page.mouse.move(hx, hy);
  await page.mouse.down();
  await page.mouse.move(hx - 70, hy - 45, { steps: 6 });
  await page.mouse.up();
  const end = (await panel.boundingBox())!;
  expect(end.x).toBeLessThan(start.x - 45);
  expect(end.y).toBeLessThan(start.y - 20);
  await openTrayMenu(page, options);
  await frame.getByRole("menuitem", { name: "Reattach Side panel", exact: true }).click();
  await expect(panel).toHaveCount(0);
  await expect(draft).toHaveValue("Keep the review draft");
});

test("bubble and panel drags share snap positions and Escape restores the previous placement", async ({ page }) => {
  const frame = await openCanvasPreview(page, release);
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
  await expect(frame.locator('[data-snap-surface="bubble"] span').first()).toHaveAttribute("data-selected", "true");
  await page.mouse.up();
  await expect(bubble).toHaveAttribute("data-alignment", "left");
  await bubble.click();
  const panel = frame.locator("[data-floating-panel]");
  await expect(panel).toHaveAttribute("data-alignment", "left");
  const handle = panel.getByRole("button", { name: "Move Side panel" });
  await begin(handle, 0.5, workspace.x + workspace.width * 0.9);
  await expect(frame.locator('[data-snap-surface="panel"] span').last()).toHaveAttribute("data-selected", "true");
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(panel).toHaveAttribute("data-alignment", "left");
  await expect(frame.locator("[data-snap-surface]")).toHaveCount(0);
  await begin(handle, 0.5, workspace.x + workspace.width * 0.9);
  await page.mouse.up();
  await expect(panel).toHaveAttribute("data-alignment", "right");
  await panel.getByRole("button", { name: "Move Side panel" }).press("Shift+F10");
  await frame.getByRole("menuitem", { name: "Close panel", exact: true }).click();
  await expect(bubble).toHaveAttribute("data-alignment", "right");
  await expect(bubble).toBeFocused();
});

test("Release action bar reorients when docked and opens its workspace views", async ({ page }) => {
  const frame = await openCanvasPreview(page, release);
  const bar = frame.getByRole("toolbar", { name: "Default workspace actions" });
  await expect(bar).toHaveAttribute("aria-orientation", "vertical");
  await expect(bar).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(bar).toHaveCSS("border-top-width", "0px");
  const grip = frame.getByRole("button", { name: "Move Action bar" });
  await grip.press("Space");
  await grip.press("ArrowUp");
  await grip.press("Enter");
  const width = (await frame.locator("[data-core-workbench]").boundingBox())!.width;
  for (const edge of ["ArrowUp", "ArrowDown"]) {
    if (edge === "ArrowDown") {
      await grip.press("Space");
      await grip.press(edge);
      await grip.press("Enter");
    }
    await expect(bar).toHaveAttribute("aria-orientation", "horizontal");
    await expect.poll(async () => (await bar.boundingBox())!.width).toBeCloseTo(width, 0);
  }
  await bar.getByRole("button", { name: "Review activity" }).click();
  await expect(
    frame.locator('[data-workbench-pane="main"]').getByRole("tab", { name: "Review activity", selected: true }),
  ).toBeVisible();
  await bar.getByRole("button", { name: "Validation output" }).click();
  await expect(
    frame.locator('[data-workbench-pane="bottom"]').getByRole("tab", { name: "Output", selected: true }),
  ).toBeVisible();
});

test("Main stays available after its last tab closes while empty auxiliary panels close", async ({ page }) => {
  const frame = await openCanvasPreview(page, release);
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
  const output = frame.getByRole("button", { name: "Validation output", exact: true });
  await output.click();
  await main.locator("[data-panel-handle]").click({ button: "right" });
  await expect(frame.getByRole("menuitem", { name: /Dock/ }).first()).toBeVisible();
  await expect(frame.getByRole("menuitem", { name: "Close panel", exact: true })).toHaveCount(0);
  await page.keyboard.press("Escape");
  const bottom = frame.getByRole("region", { name: "Bottom panel", exact: true });
  await bottom.getByRole("button", { name: "Close Output", exact: true }).click();
  await expect(bottom).toBeHidden();
  await frame.getByRole("button", { name: "Review activity", exact: true }).click();
  await expect(main.getByRole("tab", { name: "Review activity" })).toBeVisible();
});
