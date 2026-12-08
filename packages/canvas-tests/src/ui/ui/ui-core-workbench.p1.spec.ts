import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

import { openWorkbenchNotes, workbench } from "./open-workbench-notes";

test("project navigation can be reordered without opening a different page", async ({ page }) => {
  const frame = await openCanvasPreview(page, workbench);
  const nav = frame.getByRole("navigation", { name: "Project navigation" });
  const project = nav.getByRole("tree", { name: "Project pages" });
  const first = project.getByRole("treeitem").first();
  const home = nav.getByRole("treeitem", { name: "Home", exact: true });
  const notes = project.getByRole("treeitem", { name: "Notes", exact: true });
  const files = project.getByRole("treeitem", { name: "Files", exact: true });
  const notesRow = (await notes.locator('[data-slot="tree-label"]').boundingBox())!;
  await expect(nav.locator("header")).toContainText("Home");
  await expect(nav.locator('[data-navigation-section="middle"]')).toContainText("Notes");
  await expect(nav.locator("footer")).toContainText("Settings");
  const begin = async () => {
    const row = (await files.locator('[data-slot="tree-label"]').boundingBox())!;
    await page.mouse.move(row.x + row.width / 2, row.y + row.height / 2);
    await page.mouse.down();
    await page.mouse.move(notesRow.x + notesRow.width / 2, notesRow.y + 3, { steps: 10 });
  };
  await begin();
  await expect(first).toHaveAccessibleName("Files");
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(first).toHaveAccessibleName("Notes");
  await begin();
  await expect(first).toHaveAccessibleName("Files");
  await page.mouse.up();
  await expect(first).toHaveAccessibleName("Files");
  await expect(home).toHaveAttribute("aria-selected", "true");
  await files.press("Alt+ArrowDown");
  await expect(files).toBeFocused();
  await expect(first).toHaveAccessibleName("Notes");
  await nav.getByRole("treeitem", { name: "Notes", exact: true }).click();
  const resources = nav.getByRole("tree", { name: "Workspace resources" });
  const handoff = resources.getByRole("treeitem", { name: "Handoff notes", exact: true });
  const siblings = resources.getByRole("treeitem", { name: /^(Handoff notes|Release checklist)$/ });
  await handoff.press("Alt+ArrowUp");
  await expect(handoff).toBeFocused();
  await expect(siblings.first()).toHaveAccessibleName("Handoff notes");
  await nav.getByRole("button", { name: "Back to project" }).click();
  await expect(first).toHaveAccessibleName("Notes");
  await nav.getByRole("treeitem", { name: "Notes", exact: true }).click();
  await expect(siblings.first()).toHaveAccessibleName("Handoff notes");
});

test("the Files explorer and workspace diff browser share live file edits", async ({ page }) => {
  const frame = await openCanvasPreview(page, workbench);
  const nav = frame.getByRole("navigation", { name: "Project navigation" });
  const main = frame.getByRole("region", { name: "Main panel", exact: true });
  await nav.getByRole("treeitem", { name: "Files", exact: true }).click();
  await expect(main.getByRole("tablist")).toHaveCount(0);
  const files = main.getByRole("tree", { name: "Files", exact: true });
  const notes = files.getByRole("treeitem", { name: "notes", exact: true });
  await notes.press("ArrowLeft");
  await expect(notes).toHaveAttribute("aria-expanded", "false");
  await notes.press("ArrowRight");
  await expect(notes).toHaveAttribute("aria-expanded", "true");
  const search = main.getByRole("searchbox", { name: "Search files" });
  await search.fill("handoff");
  await expect(notes).toHaveAttribute("aria-expanded", "true");
  await notes.press("ArrowLeft");
  await expect(notes).toHaveAttribute("aria-expanded", "false");
  await notes.press("ArrowRight");
  await files.getByRole("treeitem", { name: "handoff.md", exact: true }).click();
  const editor = main.getByRole("textbox", { name: "Edit notes/handoff.md" });
  await editor.press("ControlOrMeta+a");
  await editor.pressSequentially("New handoff detail");
  await nav.getByRole("treeitem", { name: "Workspaces", exact: true }).click();
  await main.getByRole("tab", { name: "Diff", exact: true }).click();
  const changes = main.getByRole("tree", { name: "Changed files" });
  await main.getByRole("searchbox", { name: "Search changed files" }).fill("handoff");
  await changes.getByRole("treeitem", { name: "handoff.md Modified", exact: true }).click();
  await expect(main.getByRole("region", { name: "Diff for notes/handoff.md" })).toContainText("New handoff detail");
  await main.getByRole("button", { name: "Diff options" }).click();
  await main.getByRole("menuitemradio", { name: "Side by side" }).click();
  const comparison = main.getByRole("table", { name: "Side-by-side diff" });
  await expect(comparison.getByRole("columnheader", { name: "Original file" })).toBeVisible();
  await expect(comparison.getByRole("columnheader", { name: "Modified file" })).toBeVisible();
  await expect(comparison.getByRole("cell", { name: "New handoff detail" })).toBeVisible();
  await nav.getByRole("treeitem", { name: "Files", exact: true }).click();
  await expect(editor).toBeVisible();
  await expect(main.locator(".view-lines")).toContainText("New handoff detail");
});

test("workspace navigation opens standalone pages and keeps real workspace views in tabs", async ({ page }) => {
  const frame = await openCanvasPreview(page, workbench);
  const main = frame.getByRole("region", { name: "Main panel", exact: true });
  const nav = frame.getByRole("navigation", { name: "Project navigation", exact: true });
  await nav.getByRole("treeitem", { name: "Search", exact: true }).click();
  const browser = frame.getByRole("dialog", { name: "Browse resources", exact: true });
  const search = browser.getByRole("combobox", { name: "Search resources" });
  await expect(search).toBeFocused();
  const offset = await browser.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return Math.hypot(rect.left + rect.width / 2 - innerWidth / 2, rect.top + rect.height / 2 - innerHeight / 2);
  });
  expect(offset).toBeLessThan(1);
  await search.press("Escape");
  await expect(browser).toBeHidden();

  const notes = nav.getByRole("treeitem", { name: "Notes", exact: true });
  await notes.press("Enter");
  await expect(main.getByRole("heading", { name: "Welcome to Prompt Studio", exact: true })).toBeVisible();
  await expect(main.getByRole("tablist", { name: "Main panel tabs" })).toHaveCount(0);
  const back = nav.getByRole("button", { name: "Back to project" });
  await expect(back).toBeFocused();
  await back.press("Escape");
  await expect(notes).toBeFocused();
  await expect(main.getByRole("heading", { name: "Welcome to Prompt Studio", exact: true })).toBeVisible();

  await nav.getByRole("treeitem", { name: "Workspaces", exact: true }).click();
  const workspace = main.getByRole("tablist", { name: "Workspace views" });
  await expect(workspace.getByRole("tab", { name: "Files", selected: true })).toBeVisible();
  await expect(main.getByRole("tree", { name: "Files", exact: true })).toBeVisible();
  await workspace.getByRole("tab", { name: "Diff" }).click();
  await expect(main.getByRole("tabpanel", { name: "Diff" })).toContainText("release-notes.md");
  await expect(main.getByRole("tree", { name: "Files", exact: true })).toBeHidden();

  await nav.getByRole("treeitem", { name: "Settings", exact: true }).click();
  await expect(main.getByRole("heading", { name: "Settings", exact: true })).toBeVisible();
  await expect(main.getByRole("tablist")).toHaveCount(0);
  await main.getByRole("switch", { name: "Show Bottom panel" }).click();
  await expect(frame.getByRole("region", { name: "Bottom panel", exact: true })).toBeVisible();
  await main.getByRole("button", { name: "Go back" }).click();
  await expect(workspace.getByRole("tab", { name: "Diff", selected: true })).toBeVisible();
});

test("the workbench adds panels, moves live tabs, and keeps edits across placement changes", async ({ page }) => {
  const frame = await openWorkbenchNotes(page);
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
  const frame = await openWorkbenchNotes(page);
  const main = frame.getByRole("region", { name: "Main panel", exact: true });
  const side = frame.getByRole("region", { name: "Side panel", exact: true });
  await frame.getByRole("treeitem", { name: "Search", exact: true }).click();
  const search = frame.getByRole("combobox", { name: "Search resources" });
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

test("the add-tab menu opens the note browser for its panel", async ({ page }) => {
  const frame = await openWorkbenchNotes(page);
  const main = frame.getByRole("region", { name: "Main panel", exact: true });
  const side = frame.getByRole("region", { name: "Side panel", exact: true });
  const add = side.getByRole("button", { name: "Add tab to Side panel" });
  const menu = frame.getByRole("menu");
  const browser = frame.getByRole("dialog", { name: "Open note", exact: true });
  const search = browser.getByRole("combobox", { name: "Search notes" });

  await add.press("Enter");
  await expect(menu.getByRole("menuitem")).toHaveText(["New note", "Open note"]);
  await menu.getByRole("menuitem", { name: "Open note", exact: true }).press("Enter");
  await expect(search).toBeFocused();
  await expect(browser.getByRole("option", { name: "Review session" })).toHaveCount(0);
  await search.press("Escape");
  await expect(browser).toBeHidden();
  await expect(add).toBeFocused();

  await add.click();
  await menu.getByRole("menuitem", { name: "Open note", exact: true }).click();
  await search.fill("checklist");
  await search.press("Enter");
  await expect(browser).toBeHidden();
  await expect(side.getByRole("tab", { name: "Release checklist", selected: true })).toBeVisible();
  await expect(main.getByRole("tab", { name: "Release checklist" })).toHaveCount(0);
});

test("docked panels follow the Workbench frame and preserve their size through collapse", async ({ page }) => {
  const frame = await openWorkbenchNotes(page);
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
  const frame = await openWorkbenchNotes(page);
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

test("tabs take their new positions within a strip before release", async ({ page }) => {
  const frame = await openWorkbenchNotes(page);
  const tabs = frame.getByRole("tablist", { name: "Main panel tabs" });
  const first = tabs.getByRole("tab").first();
  const notes = tabs.getByRole("tab", { name: "Release notes", exact: true });
  const checklist = tabs.getByRole("tab", { name: "Release checklist", exact: true });
  const from = (await checklist.boundingBox())!;
  const to = (await notes.boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + 5, to.y + to.height / 2, { steps: 10 });
  await expect(first).toHaveAccessibleName("Release checklist");
  await page.mouse.up();
  await expect(first).toHaveAccessibleName("Release checklist");
});

test("resource breadcrumb actions move the live standalone page into Side", async ({ page }) => {
  const frame = await openCanvasPreview(page, workbench);
  const nav = frame.getByRole("navigation", { name: "Project navigation" });
  await nav.getByRole("treeitem", { name: "Search", exact: true }).click();
  await frame.getByRole("option", { name: "Release notes", exact: true }).click();
  await expect(nav.getByRole("tree", { name: "Workspace resources" })).toBeVisible();
  await nav.getByRole("button", { name: "Back to project" }).click();
  const main = frame.getByRole("region", { name: "Main panel", exact: true });
  const path = main.getByRole("navigation", { name: "Page path" });
  await expect(path.locator('[aria-current="page"]')).toHaveText("Release notes", { useInnerText: true });
  await path.getByRole("button", { name: "Actions for Release notes" }).press("Enter");
  await frame.getByRole("menuitem", { name: "Move to Side panel", exact: true }).click();
  const side = frame.getByRole("region", { name: "Side panel", exact: true });
  await expect(side.getByRole("tab", { name: "Release notes", selected: true })).toBeFocused();
  await expect(side.getByRole("textbox", { name: "Release notes" })).toBeVisible();
});

test("a cross-panel tab previews the slot it commits and Escape restores both tab strips", async ({ page }) => {
  const frame = await openWorkbenchNotes(page);
  const main = frame.getByRole("region", { name: "Main panel", exact: true });
  const side = frame.getByRole("region", { name: "Side panel", exact: true });
  const source = main.getByRole("tab", { name: "Release checklist" });
  const target = side.getByRole("tab", { name: "Review session" });
  const from = (await source.boundingBox())!;
  const to = (await target.boundingBox())!;
  const drag = async () => {
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x + 2, to.y + to.height / 2, { steps: 10 });
  };
  await drag();
  const preview = side.locator("[data-incoming-tab]");
  await expect(preview).toHaveText("Release checklist", { useInnerText: true });
  expect((await preview.boundingBox())!.x).toBeLessThan((await target.boundingBox())!.x);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(preview).toHaveCount(0);
  await expect(source).toBeVisible();
  await expect(side.getByRole("tab")).toHaveCount(1);
  await drag();
  await expect(preview).toBeVisible();
  await page.mouse.up();
  await expect(side.getByRole("tab").first()).toHaveAccessibleName("Release checklist");
  await expect(side.getByRole("tab", { name: "Release checklist", selected: true })).toBeFocused();
  await expect(source).toHaveCount(0);
});

test("narrow Workbench frames stack the panels and keep the editor controls in view", async ({ page }) => {
  const frame = await openWorkbenchNotes(page);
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
  const frame = await openWorkbenchNotes(page);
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
