import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

const recipes = "packages/ui-core/examples/gallery/recipes";
const gallery = "packages/ui-core/examples/gallery/component-gallery.canvas.tsx";

test("calendar boxes move, resize, and open their editor in place", async ({ page }) => {
  const frame = await openCanvasPreview(page, `${recipes}/calendar.canvas.tsx#Calendar`);
  const calendar = frame.getByRole("region", { name: "Schedule calendar" });
  const review = calendar.getByRole("button", { name: /^Design review,/ });
  const thursday = calendar.getByRole("region", { name: "Thursday, December 10, 2026" });
  const moved = thursday.getByRole("button", { name: /^Design review,/ });
  const original = (await review.boundingBox())!;
  const originalCard = (await calendar.locator("[data-calendar-card=design]").boundingBox())!;
  const day = (await thursday.boundingBox())!;
  const pixelsPerHour = (await calendar.locator(".pstdio-week-times > span").first().boundingBox())!.height;
  await page.mouse.move(original.x + original.width / 2, original.y + original.height / 2);
  await page.mouse.down();
  await page.mouse.move(day.x + day.width / 2, original.y + original.height / 2, { steps: 8 });
  const preview = thursday.locator("[data-calendar-preview]");
  await expect(preview).toContainText("Design review");
  await expect.poll(async () => (await preview.boundingBox())!.height).toBeCloseTo(originalCard.height, 0);
  await page.mouse.up();
  await expect(preview).toHaveCount(0);
  await expect(moved).toBeVisible();

  await moved.hover();
  const end = thursday.getByRole("button", { name: "Resize end of Design review", exact: true });
  const edge = (await end.boundingBox())!;
  await page.mouse.move(edge.x + edge.width / 2, edge.y + edge.height / 2);
  await page.mouse.down();
  await page.mouse.move(edge.x + edge.width / 2, edge.y + edge.height / 2 + pixelsPerHour / 2, { steps: 6 });
  await expect.poll(async () => (await preview.boundingBox())!.height).toBeGreaterThan(originalCard.height);
  await page.mouse.up();
  await thursday.getByRole("button", { name: "Resize start of Design review", exact: true }).press("ArrowUp");

  await moved.click();
  const editor = thursday.getByRole("form", { name: "Edit event", exact: true });
  await expect(editor.getByLabel("Date", { exact: true })).toHaveValue("2026-12-10");
  await expect(editor.getByLabel("Start time", { exact: true })).toHaveValue("09:45");
  await expect(editor.getByLabel("End time", { exact: true })).toHaveValue("12:00");
  await editor.getByRole("textbox", { name: "Title", exact: true }).fill("Design walkthrough");
  await editor.getByRole("button", { name: "Save event", exact: true }).click();
  await expect(thursday.getByRole("button", { name: /^Design walkthrough, 09:/ })).toBeVisible();

  const wednesday = calendar.getByRole("region", { name: "Wednesday, December 9, 2026" });
  await wednesday.getByRole("button", { name: "Add event on December 9, 2026", exact: true }).press("Enter");
  const create = wednesday.getByRole("form", { name: "New event", exact: true });
  await create.getByRole("textbox", { name: "Title", exact: true }).fill("Studio sync");
  await create.getByRole("button", { name: "Save event", exact: true }).click();
  await expect(wednesday.getByRole("button", { name: /^Studio sync,/ })).toBeVisible();

  await calendar.getByRole("button", { name: "Month", exact: true }).click();
  const grid = calendar.getByRole("grid");
  await grid.getByRole("button", { name: /Studio sync/ }).press("Enter");
  const monthEditor = grid.getByRole("form", { name: "Edit event", exact: true });
  await expect(monthEditor.getByRole("textbox", { name: "Title", exact: true })).toBeFocused();
  await monthEditor.getByRole("switch", { name: "All day", exact: true }).click();
  await monthEditor.getByRole("button", { name: "Save event", exact: true }).click();
  const allDay = grid.getByRole("button", { name: "Studio sync, All day", exact: true });
  await expect(allDay).toBeFocused();
  await allDay.click();
  await monthEditor.getByRole("button", { name: "Delete event", exact: true }).click();
  await expect(allDay).toHaveCount(0);
});

test("drawing handles resize the shape in place by pointer and keyboard", async ({ page }) => {
  const frame = await openCanvasPreview(page, `${recipes}/drawing.canvas.tsx#Canvas`);
  const canvas = frame.getByRole("region", { name: "Drawing canvas", exact: true });
  const shape = canvas.getByRole("button", { name: "Cover", exact: true });
  const handle = canvas.getByRole("button", { name: "Resize Cover from bottom right", exact: true });
  const position = await handle.boundingBox();
  const before = await shape.boundingBox();
  if (!position || !before) throw new Error("Missing drawing shape or resize handle");
  const x = position.x + position.width / 2;
  const y = position.y + position.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 30, y + 20, { steps: 6 });
  await expect.poll(async () => (await shape.boundingBox())!.width).toBeGreaterThan(before.width + 12);
  await page.mouse.up();
  const resized = (await shape.boundingBox())!.width;
  await handle.press("Shift+ArrowLeft");
  await expect.poll(async () => (await shape.boundingBox())!.width).toBeLessThan(resized);

  await canvas.getByRole("button", { name: "Studio draft", exact: true }).press("F2");
  const text = canvas.getByRole("textbox", { name: "Edit Studio draft", exact: true });
  await text.fill("Studio release");
  await text.press("Enter");
  await expect(canvas.getByRole("button", { name: "Studio release", exact: true })).toBeFocused();
});

test("Marmalade edits the selected text in place and preserves it when editing is canceled", async ({ page }) => {
  const frame = await openCanvasPreview(
    page,
    "packages/ui-core/examples/gallery/showcases/marmalade.canvas.tsx#Marmalade",
  );
  const canvas = frame.getByRole("region", { name: "Drawing canvas", exact: true });
  const title = canvas.getByRole("button", { name: "Canvas layer: Title", exact: true });
  const credit = canvas.getByRole("button", { name: "Canvas layer: Credit", exact: true });
  const editor = canvas.getByRole("textbox", { name: "Edit Title", exact: true });
  await title.click();
  await expect(editor).toBeFocused();
  await expect(frame.getByRole("treeitem", { name: "Title", exact: true, selected: true })).toBeVisible();
  await page.keyboard.type("Ocean study");
  await editor.press("Enter");
  await expect(title).toHaveText("Ocean study");
  await expect(credit).toContainText("Katsushika Hokusai");
  await title.click();
  await page.keyboard.type("Discard");
  await editor.press("Escape");
  await expect(title).toHaveText("Ocean study");
  await expect(canvas.getByRole("group", { name: "Move Title" })).toBeFocused();
  await page.keyboard.type("Second draft");
  await expect(editor).toHaveValue("Second draft");
  await editor.press("Enter");
  await expect(title).toHaveText("Second draft");
});

test("Marmalade previews effects on the selected layer and applies them as one edit", async ({ page }) => {
  const frame = await openCanvasPreview(
    page,
    "packages/ui-core/examples/gallery/showcases/marmalade.canvas.tsx#Marmalade",
  );
  const title = frame.locator('[aria-label="Canvas layer: Title"] .marmalade-artwork-text');
  const credit = frame.locator('[aria-label="Canvas layer: Credit"] .marmalade-artwork-text');
  const effects = frame.getByRole("button", { name: "Layer effects", exact: true });
  const dialog = frame.getByRole("dialog", { name: "Layer effects", exact: true });
  const glow = dialog.getByRole("switch", { name: "Glow", exact: true });
  await effects.click();
  await glow.click();
  await expect(title).not.toHaveCSS("text-shadow", "none");
  await expect(credit).toHaveCSS("text-shadow", "none");
  await dialog.getByRole("slider", { name: "Glow size (px)", exact: true }).press("ArrowRight");
  await expect(dialog.getByRole("textbox", { name: "Glow size (px)", exact: true })).toHaveValue("13");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(title).toHaveCSS("text-shadow", "none");
  await expect(effects).toBeFocused();

  await effects.click();
  await expect(glow).not.toBeChecked();
  await glow.click();
  await dialog.getByRole("tab", { name: "Outline", exact: true }).click();
  await dialog.getByRole("switch", { name: "Outline", exact: true }).click();
  await dialog.getByRole("button", { name: "Apply effects", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(title).not.toHaveCSS("text-shadow", "none");
  await expect(title).toHaveCSS("-webkit-text-stroke-width", "2px");
  await frame.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(title).toHaveCSS("text-shadow", "none");
  await expect(title).toHaveCSS("-webkit-text-stroke-width", "0px");
});

test("anchor buttons have keyboard tooltips and quality selection honors reduced motion", async ({ page }) => {
  const frame = await openCanvasPreview(page, `${gallery}#ParameterAuthoring`);
  const anchor = frame.getByRole("group", { name: "Anchor", exact: true });
  const topLeft = anchor.getByRole("button", { name: "Top left", exact: true });
  await frame.getByRole("textbox", { name: "Seed", exact: true }).press("Tab");
  await expect(topLeft).toBeFocused();
  await expect(frame.getByRole("tooltip").filter({ hasText: "Top left" })).toBeVisible();
  await topLeft.press("Enter");
  await expect(topLeft).toHaveAttribute("aria-pressed", "true");

  const color = frame.getByRole("textbox", { name: "Accent color", exact: true });
  await color.fill("#b54036");
  await color.press("Enter");
  await frame.getByRole("button", { name: "Choose accent color", exact: true }).click();
  const picker = frame.getByRole("dialog", { name: "Choose accent color", exact: true });
  await expect(picker.locator('[data-slot="color-picker-area"]')).toBeVisible();
  await picker.locator('[data-slot="color-picker-area"]').click({ position: { x: 25, y: 30 } });
  await expect(color).not.toHaveValue(/#b54036/i);
  await page.keyboard.press("Escape");

  const quality = frame.getByRole("radiogroup", { name: "Quality", exact: true });
  const indicator = quality.locator('[data-slot="segmented-control-indicator"]');
  await quality.getByRole("radio", { name: "Draft", exact: true }).click();
  await expect(quality.getByRole("radio", { name: "Draft", checked: true })).toBeVisible();
  expect(await indicator.evaluate((element) => getComputedStyle(element).transitionProperty)).toContain("left");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await quality.getByRole("radio", { name: "Detailed", exact: true }).click();
  await expect(quality.getByRole("radio", { name: "Detailed", checked: true })).toBeVisible();
  expect(await indicator.evaluate((element) => getComputedStyle(element).transitionProperty)).toBe("none");
});

test("dashboard widgets resize and reorder from the widget controls", async ({ page }) => {
  const frame = await openCanvasPreview(page, `${recipes}/dashboard.canvas.tsx#Release`);
  const dashboard = frame.getByRole("region", { name: "Release dashboard", exact: true });
  const released = dashboard.getByRole("region", { name: "Changes released", exact: true });
  const before = (await released.boundingBox())!.width;
  await dashboard.getByRole("button", { name: "Resize Changes released", exact: true }).press("ArrowRight");
  await expect.poll(async () => (await released.boundingBox())!.width).toBeGreaterThan(before * 1.5);
  await dashboard.getByRole("button", { name: "Move Changes released", exact: true }).press("Alt+ArrowRight");
  await expect(dashboard.getByRole("heading").first()).toHaveText("Checks passing");
});

test("workflow nodes stay draggable and their connections follow across pointer and keyboard moves", async ({
  page,
}) => {
  const frame = await openCanvasPreview(page, `${recipes}/workflow.canvas.tsx#Workflow`);
  const graph = frame.getByRole("region", { name: "Workflow graph" });
  const node = graph.getByRole("group", { name: "Move Release requested" });
  const zoom = frame.getByRole("group", { name: "Canvas zoom" });
  const fittedWidth = (await node.boundingBox())!.width;
  await zoom.getByRole("button", { name: "Zoom in", exact: true }).click();
  await expect.poll(async () => (await node.boundingBox())!.width).toBeGreaterThan(fittedWidth);
  await zoom.getByRole("button", { name: "Fit to content", exact: true }).click();
  await expect.poll(async () => (await node.boundingBox())!.width).toBeCloseTo(fittedWidth);
  const wire = graph.locator(".pstdio-workflow-wires path").first();
  const path = await wire.getAttribute("d");
  expect(path).toMatch(/^M /);
  const position = await node.boundingBox();
  expect(position).not.toBeNull();
  const { x, y, width, height } = position!;
  const centerX = x + width / 2;
  const centerY = y + height / 2;

  await page.mouse.move(centerX, centerY);
  await page.mouse.down();
  await page.mouse.move(centerX + 38, centerY + 28, { steps: 6 });
  await expect(node).toHaveAttribute("data-moving", "");
  await expect(wire).not.toHaveAttribute("d", path!);
  await page.mouse.up();
  await expect(node).not.toHaveAttribute("data-moving", "");
  expect((await node.boundingBox())!.x).toBeGreaterThan(x + 25);

  const afterDrag = await wire.getAttribute("d");
  await node.press("Alt+Shift+ArrowDown");
  await expect(wire).not.toHaveAttribute("d", afterDrag!);
});

test("selected rich text exposes formatting and the configured behavior action", async ({ page }) => {
  const frame = await openCanvasPreview(page, `${recipes}/rich-text.canvas.tsx#RichText`);
  const editor = frame.getByRole("textbox", { name: "Release notes", exact: true });
  const toolbar = frame.getByRole("toolbar", { name: "Text formatting" });
  await expect(toolbar).toHaveCount(0);
  const task = editor.getByRole("checkbox", { name: "Review keyboard interactions" });
  await task.click({ position: { x: 6, y: 8 } });
  await expect(task).toBeChecked();
  const heading = editor.getByRole("heading", { name: "Release notes" });
  await heading.getByText("Release notes", { exact: true }).dblclick({ position: { x: 8, y: 8 } });
  await toolbar.getByRole("button", { name: "Italic", exact: true }).click();
  await expect(heading.locator("em")).toBeVisible();
  await editor.press("Alt+F10");
  await expect(toolbar.getByRole("button", { name: "Bold", exact: true })).toBeFocused();
  await toolbar.getByRole("button", { name: "Insert link" }).click();
  await frame.getByRole("textbox", { name: "Link URL" }).fill("https://example.com/notes");
  await frame.getByRole("button", { name: "Apply link" }).click();
  await expect(heading.getByRole("link")).toHaveAttribute("href", "https://example.com/notes");
  await heading.getByText("Release", { exact: true }).dblclick();
  await expect(toolbar.getByRole("button", { name: "Divider" })).toHaveCount(0);
  await editor.press("ArrowRight");
  await expect(toolbar).toHaveCount(0);
});

test("code editor supports editing, undo, line numbers and read-only mode", async ({ page }) => {
  const frame = await openCanvasPreview(page, `${recipes}/code-editor.canvas.tsx#TypeScript`);
  const editor = frame.getByRole("textbox", { name: "Release notes TypeScript source" });
  const lines = frame.locator(".view-lines");
  await editor.focus();
  await page.keyboard.type("// draft");
  await expect(lines).toContainText("// draft");
  // Monaco resolves shortcuts against the browser profile, which can differ from the test runner OS.
  const undo = await editor.evaluate(() => (navigator.userAgent.includes("Macintosh") ? "Meta+z" : "Control+z"));
  await editor.press(undo);
  await expect(lines).not.toContainText("// draft");
  const controls = page.frameLocator("[data-verification-host]").getByRole("complementary", { name: "Frame editor" });
  await controls.getByRole("checkbox", { name: "Line numbers" }).press("Space");
  await expect(frame.locator(".line-numbers")).toHaveCount(0);
  await controls.getByRole("checkbox", { name: "Read only" }).press("Space");
  await editor.focus();
  await page.keyboard.type("unchanged");
  await expect(lines).not.toContainText("unchanged");
});

test("settings apply switches and selections immediately and return focus from the folder picker", async ({ page }) => {
  const frame = await openCanvasPreview(page, `${recipes}/settings-menu.canvas.tsx#General`);
  const workspace = frame.getByRole("switch", { name: "Default permissions" });
  const full = frame.getByRole("switch", { name: "Full access" });
  await expect(workspace).toBeDisabled();
  await full.press("Space");
  await expect(workspace).toBeEnabled();
  await workspace.press("Space");
  await expect(workspace).not.toBeChecked();

  const language = frame.getByRole("combobox", { name: "App language" });
  await language.click();
  await frame.getByRole("option", { name: "Français" }).click();
  await expect(language).toContainText("Français");

  const change = frame.getByRole("button", { name: "Change folder for chats outside projects" });
  await change.click();
  const search = frame.getByRole("combobox", { name: "Search folders" });
  await search.fill("Projects");
  await search.press("Enter");
  await expect(frame.getByRole("region", { name: "General" })).toContainText("~/Projects");
  await expect(change).toBeFocused();
  await expect(language).toContainText("Français");
});
