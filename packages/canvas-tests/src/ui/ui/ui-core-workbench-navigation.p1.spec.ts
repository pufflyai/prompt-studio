import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";
import { workbench } from "./open-workbench-notes";

test("project pages can be grouped and moved between all navigation sections", async ({ page }) => {
  const frame = await openCanvasPreview(page, workbench);
  const notes = frame.getByRole("treeitem", { name: "Notes", exact: true });
  const projectPages = frame.getByRole("tree", { name: "Project pages" });
  const name = projectPages.getByRole("textbox", { name: "Group name" });
  await notes.click({ button: "right" });
  await frame.getByRole("menuitem", { name: "New group" }).click();
  await expect(name).toBeFocused();
  await expect(frame.getByRole("dialog")).toHaveCount(0);
  await name.press("Escape");
  await expect(notes).toBeFocused();
  await notes.press("Shift+F10");
  await frame.getByRole("menuitem", { name: "New group" }).click();
  await expect(name).toBeFocused();
  await name.fill("Planning");
  await name.press("Enter");
  const group = frame.getByRole("treeitem", { name: "Planning", exact: true });
  await expect(group.getByRole("treeitem", { name: "Notes", exact: true })).toBeVisible();

  const sessions = projectPages.getByRole("treeitem", { name: "Sessions", exact: true });
  await sessions.press("Shift+F10");
  await expect(frame.getByRole("menuitem", { name: "Move to group Planning" })).toBeVisible();
  await frame.getByRole("menuitem", { name: "New group" }).click();
  await name.fill("planning");
  await name.press("Enter");
  await expect(name).toHaveAccessibleDescription("A group with this name already exists.");
  await expect(name).toBeFocused();
  await name.press("Escape");
  await expect(sessions).toBeFocused();

  const files = frame.getByRole("treeitem", { name: "Files", exact: true });
  const fileRow = (await files.locator('[data-slot="tree-label"]').boundingBox())!;
  const groupRow = (await group.locator(':scope > [data-slot="tree-label"]').boundingBox())!;
  await page.mouse.move(fileRow.x + fileRow.width / 2, fileRow.y + fileRow.height / 2);
  await page.mouse.down();
  await page.mouse.move(groupRow.x + groupRow.width / 2, groupRow.y + groupRow.height * 0.4, { steps: 12 });
  await group.evaluate(async (element) => {
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const tree = element.closest('[role="tree"]');
    await Promise.all(
      tree?.getAnimations({ subtree: true }).map((animation) => animation.finished.catch(() => {})) ?? [],
    );
  });
  await expect(group).toHaveAttribute("data-navigation-drop", "inside");
  await page.mouse.up();
  await expect(group.getByRole("treeitem", { name: "Files", exact: true })).toBeVisible();

  const inGroup = group.getByRole("treeitem", { name: "Files", exact: true });
  const groupHeight = (await group.boundingBox())!.height;
  const groupedRow = (await inGroup.locator('[data-slot="tree-label"]').boundingBox())!;
  const sessionRow = (await sessions.locator('[data-slot="tree-label"]').boundingBox())!;
  await page.mouse.move(groupedRow.x + groupedRow.width / 2, groupedRow.y + groupedRow.height / 2);
  await page.mouse.down();
  await page.mouse.move(sessionRow.x + sessionRow.width / 2, sessionRow.y + 3, { steps: 10 });
  await expect(sessions).toHaveAttribute("data-navigation-drop", "before");
  await expect.poll(async () => (await group.boundingBox())!.height).toBeLessThan(groupHeight);
  await expect.poll(async () => (await sessions.boundingBox())!.height).toBeGreaterThan(sessionRow.height);
  await page.mouse.up();
  await expect(inGroup).toHaveCount(0);
  await expect(projectPages.getByRole("treeitem", { name: "Files", exact: true })).toBeVisible();

  const home = frame.getByRole("treeitem", { name: "Home", exact: true });
  const start = (await home.boundingBox())!;
  const end = (await frame.locator('[data-navigation-section="footer"]').boundingBox())!;
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(end.x + end.width / 2, end.y + end.height - 2, { steps: 12 });
  await page.mouse.up();
  await expect(
    frame.getByRole("tree", { name: "Project tools" }).getByRole("treeitem", { name: "Home" }),
  ).toBeVisible();

  await group.press("Shift+F10");
  await frame.getByRole("menuitem", { name: "Move to header" }).click();
  await expect(
    frame.getByRole("tree", { name: "Project shortcuts" }).getByRole("treeitem", { name: "Planning" }),
  ).toBeVisible();

  await notes.press("Enter");
  const back = frame.getByRole("button", { name: "Back to project" });
  await expect(back).toBeFocused();
  await back.press("Escape");
  await expect(notes).toBeFocused();
});

test("the Reorderable Pages example moves rows as the pointer passes them", async ({ page }) => {
  const frame = await openCanvasPreview(
    page,
    "packages/ui-core/examples/gallery/component-gallery.canvas.tsx#TreeNavigation",
  );
  const tree = frame.getByRole("tree", { name: "Pinned pages" });
  const first = tree.getByRole("treeitem").first();
  const source = tree.getByRole("treeitem", { name: "Changelog" });
  const row = source.locator('[data-slot="tree-label"]');
  await expect(row).toHaveCSS("cursor", "pointer");
  const start = (await source.locator('[data-slot="tree-label"]').boundingBox())!;
  const end = (await first.locator('[data-slot="tree-label"]').boundingBox())!;
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  await page.mouse.down();
  await expect(row).toHaveCSS("cursor", "pointer");
  await page.mouse.move(end.x + end.width / 2, end.y + 3, { steps: 10 });
  await expect(row).toHaveCSS("cursor", "grabbing");
  await expect(first).toHaveAccessibleName("Changelog");
  await page.mouse.up();
  await expect(row).toHaveCSS("cursor", "pointer");
  await source.press("Alt+ArrowDown");
  await expect(source).toBeFocused();
  await expect(first).toHaveAccessibleName("Overview");
});

test("Prompt Dark and Prompt Light apply the secondary panel surface and share the command border", async ({
  page,
}) => {
  const frame = await openCanvasPreview(page, workbench);
  await frame.getByRole("treeitem", { name: "Sessions", exact: true }).click();
  const app = frame.locator("[data-core-workbench]");
  const surface = frame.locator("[data-pstdio-theme]").filter({ has: app }).last();
  const main = frame.getByRole("region", { name: "Main panel", exact: true });
  const side = frame.getByRole("region", { name: "Side panel", exact: true });
  const shell = page.frameLocator("[data-verification-host]");
  const theme = shell.getByRole("button", { name: "Theme for Default workspace", exact: true });
  const color = (node: Element) => getComputedStyle(node).backgroundColor;
  for (const mode of ["Dark", "Light"]) {
    await theme.click();
    await shell.getByRole("menuitem", { name: `Prompt ${mode}`, exact: true }).click();
    await expect(surface).toHaveCSS("color-scheme", mode.toLowerCase());
    await expect(side).not.toHaveCSS("background-color", await main.evaluate(color));
    await app.getByRole("treeitem", { name: "Search", exact: true }).click();
    const browser = frame.getByRole("dialog", { name: "Browse resources" });
    await expect(browser).toHaveCSS(
      "border-top-color",
      await main.evaluate((node) => getComputedStyle(node).borderTopColor),
    );
    await browser.getByRole("combobox").press("Escape");
  }
});

test("Search keeps its row styling and drag preview as it moves between sections", async ({ page }) => {
  const frame = await openCanvasPreview(page, workbench);
  const nav = frame.getByRole("navigation", { name: "Project navigation" });
  const searchItem = nav.getByRole("treeitem", { name: "Search", exact: true });
  const search = searchItem.locator('[data-slot="tree-label"]');
  const files = nav.getByRole("treeitem", { name: "Files", exact: true }).locator('[data-slot="tree-label"]');
  for (const property of ["height", "font-size", "padding-inline-start", "padding-inline-end", "color"]) {
    await expect(search).toHaveCSS(
      property,
      await files.evaluate((node, property) => getComputedStyle(node).getPropertyValue(property), property),
    );
  }
  const header = nav.getByRole("tree", { name: "Project shortcuts" });
  const pages = nav.getByRole("tree", { name: "Project pages" });
  const home = header.getByRole("treeitem", { name: "Home", exact: true }).locator('[data-slot="tree-label"]');
  const transfer = async (target: typeof home) => {
    const source = (await search.boundingBox())!;
    const destination = (await target.boundingBox())!;
    await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
    await page.mouse.down();
    await page.mouse.move(destination.x + destination.width / 2, destination.y + destination.height / 2, { steps: 10 });
    const preview = frame.locator("[data-drag-preview]");
    await expect(preview).toBeVisible();
    await expect(preview).toHaveText("Search");
    await page.mouse.up();
  };
  await transfer(files);
  await expect(pages.getByRole("treeitem", { name: "Search", exact: true })).toBeVisible();
  await transfer(home);
  await expect(header.getByRole("treeitem", { name: "Search", exact: true })).toBeVisible();
  await searchItem.click();
  await expect(frame.getByRole("dialog", { name: "Browse resources" })).toBeVisible();
});

test("Files can be moved into a folder with the pointer and back with a keyboard menu", async ({ page }) => {
  const frame = await openCanvasPreview(page, workbench);
  await frame.getByRole("treeitem", { name: "Files", exact: true }).click();
  const tree = frame.getByRole("tree", { name: "Files", exact: true });
  const file = tree.getByRole("treeitem", { name: "README.md", exact: true });
  await file.click();
  const src = tree.getByRole("treeitem", { name: "src", exact: true });
  const label = (await src.locator(':scope > [data-slot="tree-label"]').boundingBox())!;
  const row = (await file.locator('[data-slot="tree-label"]').boundingBox())!;
  await page.mouse.move(row.x + row.width / 2, row.y + row.height / 2);
  await page.mouse.down();
  await page.mouse.move(label.x + label.width / 2, label.y + label.height / 2, { steps: 10 });
  await expect(src).toHaveAttribute("data-navigation-drop", "inside");
  await page.mouse.up();
  await expect(src.getByRole("treeitem", { name: "README.md", exact: true })).toBeFocused();
  await expect(frame.getByRole("textbox", { name: "Edit src/README.md", exact: true })).toBeVisible();
  const search = frame.getByRole("searchbox", { name: "Search files" });
  await search.fill("src/");
  await file.press("Shift+F10");
  await frame.getByRole("menuitem", { name: "Move to Files root" }).click();
  await expect(search).toBeFocused();
  await expect(file).toHaveCount(0);
  await expect(frame.getByRole("textbox", { name: "Edit README.md", exact: true })).toBeVisible();
  await search.press("Escape");
  await expect(file).toBeVisible();
  const source = tree.getByRole("treeitem", { name: "workbench.ts", exact: true });
  await source.press("Shift+F10");
  await frame.getByRole("menuitem", { name: "Move to Files root" }).click();
  await expect(src).toBeVisible();
  await expect(src.getByRole("treeitem", { name: "workbench.ts", exact: true })).toHaveCount(0);
  await source.press("Shift+F10");
  await frame.getByRole("menuitem", { name: "Move to folder src", exact: true }).click();
  await expect(src.getByRole("treeitem", { name: "workbench.ts", exact: true })).toBeFocused();
});

test("Workbench status widgets open popovers and reorder by pointer and keyboard", async ({ page }) => {
  const frame = await openCanvasPreview(page, workbench);
  const widgets = frame.getByRole("group", { name: "Status widgets" });
  const buttons = widgets.getByRole("button");
  const branch = widgets.getByRole("button", { name: "Branch: main" });
  const workspace = widgets.getByRole("button", { name: "Workspace: Local" });
  await expect(buttons.first()).toHaveAccessibleName("Branch: main");
  await workspace.click();
  await frame.getByRole("button", { name: "Disconnect preview" }).click();
  const offline = widgets.getByRole("button", { name: "Workspace: Offline" });
  await expect(offline).toBeVisible();
  await frame.getByRole("button", { name: "Close", exact: true }).click();
  await offline.press("Alt+ArrowLeft");
  await expect(offline).toBeFocused();
  await expect(buttons.nth(1)).toHaveAccessibleName("Workspace: Offline");
  await widgets.evaluate(async (element) => {
    await Promise.all(element.getAnimations({ subtree: true }).map((animation) => animation.finished.catch(() => {})));
  });
  const source = (await offline.boundingBox())!;
  const end = (await branch.boundingBox())!;
  await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
  await page.mouse.down();
  await page.mouse.move(end.x + 3, end.y + end.height / 2, { steps: 10 });
  await expect(buttons.first()).toHaveAccessibleName("Workspace: Offline");
  await page.mouse.up();
  await expect(buttons.first()).toHaveAccessibleName("Workspace: Offline");
});

test("scrolling during a drag refreshes the destination under a stationary pointer", async ({ page }) => {
  const frame = await openCanvasPreview(page, workbench);
  const pages = frame.getByRole("tree", { name: "Project pages" });
  const notes = pages.getByRole("treeitem", { name: "Notes", exact: true });
  await notes.press("Shift+F10");
  await frame.getByRole("menuitem", { name: "New group" }).click();
  const name = pages.getByRole("textbox", { name: "Group name" });
  await name.fill("Planning");
  await name.press("Enter");
  await frame.locator('[data-navigation-section="middle"]').evaluate((node) => {
    node.style.blockSize = "125px";
  });
  const sessions = pages.getByRole("treeitem", { name: "Sessions", exact: true });
  const source = (await notes.locator('[data-slot="tree-label"]').boundingBox())!;
  const end = (await sessions.locator('[data-slot="tree-label"]').boundingBox())!;
  await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
  await page.mouse.down();
  await page.mouse.move(end.x + end.width / 2, end.y + 3, { steps: 10 });
  await expect(sessions).toHaveAttribute("data-navigation-drop", "before");
  await page.mouse.wheel(0, 49);
  const viewport = frame.locator('[data-navigation-section="middle"] [data-slot="scroll-area-viewport"]').first();
  await expect.poll(() => viewport.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
  await expect(sessions).not.toHaveAttribute("data-navigation-drop", "before");
  const marker = pages.locator("[data-navigation-drop]");
  await expect(marker).toHaveAttribute("data-navigation-value", /^(files|workspace)$/);
  const target = await marker.getAttribute("data-navigation-value");
  const edge = await marker.getAttribute("data-navigation-drop");
  await page.mouse.up();
  await expect(pages.locator("[data-navigation-drop]")).toHaveCount(0);
  const rows = await pages
    .locator(":scope > [data-navigation-value]")
    .evaluateAll((nodes) => nodes.map((node) => (node as HTMLElement).dataset.navigationValue));
  expect(rows.indexOf("notes")).toBe(rows.indexOf(target!) + (edge === "before" ? -1 : 1));
});
