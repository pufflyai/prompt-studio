import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

// Critical: moving a page must preserve native edits and keep Main navigation usable.
test("a resource page moves into Side and reopening brings the same live editor to Main", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/pstdio-workbench/src/react/workbench/resource-pages.canvas.tsx#Interactive",
  );
  const main = preview.locator('[data-workbench-panel="main"]');
  const side = preview.locator('[data-workbench-panel="side"]');
  const header = main.locator('[data-workbench-panel-header="main"]');
  await expect(header).toHaveCount(1);
  await expect(header.getByRole("tab")).toHaveCount(0);
  const editor = main.locator('[data-resource-editor="A"]');
  await editor.getByRole("textbox").fill("Keep this native draft");
  const mount = await editor.getAttribute("data-editor-mount");
  const properties = preview.getByText("Properties for A", { exact: true });
  if (!(await properties.isVisible()))
    await main.getByRole("button", { name: "Open Main right menu", exact: true }).click();
  await expect(properties).toBeVisible();
  await main.getByRole("button", { name: /^(Open|Close) Main right menu$/ }).click();
  await expect(properties).toBeHidden();

  const breadcrumb = header.locator("[data-workbench-page-drag-handle]");
  await expect(breadcrumb).toHaveCSS("cursor", "grab");
  const source = (await breadcrumb.boundingBox())!;
  const target = (await side.getByRole("tab", { name: /Companion/ }).boundingBox())!;
  await page.mouse.move(source.x + source.width * 0.65, source.y + source.height / 2);
  await page.mouse.down();
  await page.mouse.move(source.x + source.width * 0.65, source.y + source.height / 2 + 10, { steps: 3 });
  const previewTab = side.locator("[data-tab-drop-preview]");
  const sideViewport = side.locator('[data-scope="scroll-area"][data-part="viewport"]:has([role=tablist])');
  await sideViewport.evaluate((node) => {
    node.style.width = "20px";
  });
  const body = (await side.filter({ visible: true }).boundingBox())!;
  await page.mouse.move(body.x + body.width / 2, body.y + body.height / 2, { steps: 6 });
  await expect(side.locator("[data-panel-preview]")).toBeVisible();
  await sideViewport.evaluate((node) => {
    node.style.removeProperty("width");
  });
  await page.mouse.move(target.x + target.width * 0.25, target.y + target.height / 2, { steps: 12 });
  await expect(previewTab).toBeVisible();
  await expect(previewTab).toHaveAttribute("data-tab-drop-preview", "before");
  await page.mouse.move(target.x + target.width * 0.75, target.y + target.height / 2, { steps: 4 });
  await expect(previewTab).toHaveAttribute("data-tab-drop-preview", "after");
  await page.mouse.up();
  await expect(previewTab).toHaveCount(0);
  await expect(side.getByRole("tab")).toHaveText([/Companion/, /Resource A/]);
  await expect(side.locator('[data-resource-editor="A"]')).toHaveAttribute("data-editor-mount", mount!);
  await expect(side.getByRole("textbox", { name: "Draft for A" })).toHaveValue("Keep this native draft");
  await expect(header.getByRole("tab")).toHaveCount(0);

  await preview.getByRole("button", { name: "Open A in Main", exact: true }).click();
  await expect(main.getByRole("textbox", { name: "Draft for A" })).toHaveValue("Keep this native draft");
  await expect(main.locator('[data-resource-editor="A"]')).toHaveAttribute("data-editor-mount", mount!);
  await expect(side.getByRole("tab", { name: /Resource A/ })).toHaveCount(0);
  await expect(header).toHaveCount(1);
  await expect(header.getByRole("tab")).toHaveCount(0);

  await header.focus();
  await header.press("Shift+F10");
  await preview.getByRole("menuitem", { name: "Move to Side", exact: true }).click();
  await expect(side.getByRole("textbox", { name: "Draft for A" })).toHaveValue("Keep this native draft");
  await expect(side.locator('[data-resource-editor="A"]')).toHaveAttribute("data-editor-mount", mount!);
});

// Critical: moving a tab to Main opens its page there with the same live editor.
test("moving a tab to Main replaces the open page with the page of its resource", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/pstdio-workbench/src/react/workbench/resource-pages.canvas.tsx#Interactive",
  );
  const main = preview.locator('[data-workbench-panel="main"]');
  const side = preview.locator('[data-workbench-panel="side"]');
  const header = main.locator('[data-workbench-panel-header="main"]');
  const editor = main.locator('[data-resource-editor="A"]');
  await editor.getByRole("textbox").fill("Keep this native draft");
  const mount = await editor.getAttribute("data-editor-mount");
  await header.focus();
  await header.press("Shift+F10");
  await preview.getByRole("menuitem", { name: "Move to Side", exact: true }).click();
  await expect(side.getByRole("textbox", { name: "Draft for A" })).toHaveValue("Keep this native draft");
  await preview.getByRole("button", { name: "Open Collection", exact: true }).click();
  await expect(header.getByRole("navigation", { name: "breadcrumb" })).toContainText("Collection");

  const sideTab = side.getByRole("tab", { name: "Resource A", exact: true });
  await sideTab.click({ button: "right" });
  await preview.getByRole("menuitem", { name: "Move to Main", exact: true }).click();
  await expect(header.locator("[data-workbench-page-drag-handle]")).toHaveText("Resource A");
  await expect(sideTab).toHaveCount(0);
  await expect(main.getByRole("textbox", { name: "Draft for A" })).toHaveValue("Keep this native draft");
  await expect(main.locator('[data-resource-editor="A"]')).toHaveAttribute("data-editor-mount", mount!);

  await preview.getByRole("button", { name: "Open B in Main", exact: true }).click();
  await expect(header.locator("[data-workbench-page-drag-handle]")).toHaveText("Resource B");
  await expect(main.getByRole("textbox", { name: "Draft for B" })).toBeVisible();
  await preview.getByRole("button", { name: "Open Home", exact: true }).click();
  await expect(header.locator("[data-workbench-page-drag-handle]")).toHaveText("Home");
});

// Critical: moving the default page clears navigation, and creation opens the page of the new record.
test("moving Home clears its selection and New record opens the standalone record page", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/pstdio-workbench/src/react/workbench/resource-pages.canvas.tsx#Interactive",
  );
  const main = preview.locator('[data-workbench-panel="main"]');
  const side = preview.locator('[data-workbench-panel="side"]');
  const header = main.locator('[data-workbench-panel-header="main"]');
  const home = preview.locator('[data-workbench-region="sidenav"]').getByRole("option", { name: "Home", exact: true });
  await home.click();
  await expect(home).toHaveAttribute("aria-selected", "true");
  const source = (await header.locator("[data-workbench-page-drag-handle]").boundingBox())!;
  const target = (await side.getByRole("tab", { name: /Companion/ }).boundingBox())!;
  await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
  await page.mouse.down();
  await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2 + 10, { steps: 3 });
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 12 });
  await page.mouse.up();
  await expect(side.getByRole("tab", { name: "Home", exact: true })).toBeVisible();
  await expect(home).toHaveAttribute("aria-selected", "false");
  await expect(main.locator('[data-workbench-tab-tray="main"]')).toHaveCount(0);
  await expect(main.getByRole("group", { name: "Available tabs" })).toHaveCount(0);
  await expect(main.getByText("No tabs available")).toHaveCount(0);
  await header.focus();
  await page.keyboard.press("Alt+Shift+N");
  await expect(header.locator("[data-workbench-page-drag-handle]")).toHaveText("Resource Created 1");
  await expect(main.getByRole("textbox", { name: "Draft for Created 1" })).toBeVisible();
  // Main routes to a child of Home, so the Sidenav selects its ancestor while the Home view stays in Side.
  await expect(header.getByRole("navigation", { name: "breadcrumb" })).toContainText("Home");
  await expect(home).toHaveAttribute("aria-selected", "true");
  await expect(side.getByRole("tab", { name: "Home", exact: true })).toBeVisible();
  await preview.getByRole("button", { name: "Open Collection", exact: true }).click();
  await expect(home).toHaveAttribute("aria-selected", "false");
  await expect(side.getByRole("tab", { name: "Home", exact: true })).toBeVisible();
});

// Critical: dragging Main must not reveal closed auxiliary destinations.
test("Main dragging cannot create a closed auxiliary panel", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/pstdio-workbench/src/react/workbench/resource-pages.canvas.tsx#Interactive",
  );
  const main = preview.locator('[data-workbench-panel="main"]');
  const header = main.locator('[data-workbench-panel-header="main"]');
  await preview.getByRole("button", { name: "Toggle Side", exact: true }).click();
  // Main can still trade places with Navigation.
  await expect(header).toHaveAttribute("data-panel-draggable", "true");
  const source = (await header.locator("[data-workbench-page-drag-handle]").boundingBox())!;
  const target = (await main.boundingBox())!;
  await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
  await page.mouse.down();
  await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2 + 10, { steps: 3 });
  await expect(header).not.toHaveAttribute("data-panel-dragging", "true");
  await expect(preview.locator('[data-workbench-edge-hit="secondary"]')).toHaveCount(0);
  await expect(preview.locator('[data-workbench-edge-hit="side"]')).toHaveCount(0);
  await page.mouse.move(target.x + target.width - 2, target.y + target.height / 2, { steps: 12 });
  await page.mouse.up();
  await expect(main.getByRole("textbox", { name: "Draft for A" })).toBeVisible();
  await expect(preview.locator('[data-workbench-panel="side"]:visible')).toHaveCount(0);
});

// Critical: resource references must leave the source editor and its input visible.
test("resource links preview unpinned in Side while ordinary opens still use Main", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/pstdio-workbench/src/react/workbench/resource-pages.canvas.tsx#Interactive",
  );
  const main = preview.locator('[data-workbench-panel="main"]');
  const side = preview.locator('[data-workbench-panel="side"]');
  const draft = main.getByRole("textbox", { name: "Draft for A" });
  await draft.fill("Keep the source");
  await preview.getByRole("button", { name: "Open B link", exact: true }).click();
  await expect(side.getByRole("tab", { name: "Resource B", exact: true })).toBeVisible();
  await expect(side.getByRole("textbox", { name: "Draft for B" })).toBeVisible();
  await expect(draft).toHaveValue("Keep the source");
  await expect(main.getByRole("tab")).toHaveCount(0);
  await preview.getByRole("button", { name: "Open B in Main", exact: true }).click();
  await expect(main.getByRole("textbox", { name: "Draft for B" })).toBeVisible();
  await expect(side.getByRole("tab", { name: "Resource B", exact: true })).toHaveCount(0);
});

// Critical: same-strip reordering uses neighbor motion even when the target overflows.
test("reordering over a clipped tab keeps the panel preview hidden", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/pstdio-workbench/src/react/workbench/resource-pages.canvas.tsx#Interactive",
  );
  const header = preview.locator('[data-workbench-panel-header="main"]');
  await header.focus();
  await header.press("Shift+F10");
  await preview.getByRole("menuitem", { name: "Move to Side", exact: true }).click();
  const side = preview.getByTestId("workbench-side-panel-attached");
  const first = side.getByRole("tab", { name: /Companion/ });
  const last = side.getByRole("tab", { name: /Resource A/ });
  await expect(last).toBeVisible();
  const viewport = side.locator('[data-scope="scroll-area"][data-part="viewport"]:has([role=tablist])');
  await viewport.evaluate((node) => {
    for (const tab of node.querySelectorAll<HTMLElement>('[role="tab"]')) tab.style.minWidth = "120px";
    node.style.width = "220px";
    node.scrollLeft = 0;
  });
  const start = (await first.boundingBox())!;
  const end = (await last.boundingBox())!;
  await page.mouse.move(start.x + start.width * 0.3, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(end.x + end.width * 0.65, end.y + end.height / 2, { steps: 12 });
  await expect(side.locator('[data-workbench-tab-drop="side"][data-drop-active]')).toBeVisible();
  await expect(side.locator("[data-panel-preview]")).toHaveCount(0);
  await viewport.evaluate((node) => {
    node.style.width = "20px";
  });
  const body = (await side.boundingBox())!;
  await page.mouse.move(body.x + body.width / 2, body.y + body.height / 2, { steps: 6 });
  await expect(side.locator('[data-workbench-tab-drop="side"][data-drop-active]')).toBeVisible();
  await expect(side.locator("[data-panel-preview]")).toHaveCount(0);
  await page.mouse.up();
  await expect(side.getByRole("tab")).toHaveText([/Resource A/, /Companion/]);
});
