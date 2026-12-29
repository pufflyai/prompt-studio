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
  await page.mouse.move(target.x + target.width * 0.75, target.y + target.height / 2, { steps: 12 });
  await page.mouse.up();
  await expect(side.getByRole("tab", { name: /Resource A/ })).toBeVisible();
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
