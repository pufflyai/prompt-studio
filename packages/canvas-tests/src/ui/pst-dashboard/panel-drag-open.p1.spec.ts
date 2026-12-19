import { expect, type Locator, type Page, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

const startDividerDrag = async (page: Page, divider: Locator, dx: number, dy: number) => {
  const bounds = (await divider.boundingBox())!;
  // The Canvas zoom controls sit below the frame at its horizontal center.
  const x = bounds.x + bounds.width * (dx === 0 ? 0.25 : 0.5);
  const y = bounds.y + bounds.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 6 });
};

const bottomTabs = "packages/pstdio-workbench/src/react/region/panel-arrangement.canvas.tsx#BottomTabs";

test("reopen the navigation, side, and bottom panels from their closed dividers", async ({ page }) => {
  const preview = await openCanvasPreview(page, bottomTabs);
  const draft = preview.getByRole("textbox", { name: "Retained draft", includeHidden: true });
  await draft.fill("Keep the unsaved bottom panel draft");

  const panels = [
    { divider: "Resize sidenav", panel: "Sidenav", dx: 240, dy: 0 },
    { divider: "Resize Side Panel", panel: "Side Panel", dx: -350, dy: 0 },
    { divider: "Resize Secondary Panel", panel: "Bottom Panel", dx: 0, dy: -180 },
  ];

  for (const { divider, panel, dx, dy } of panels) {
    const hide = preview.getByRole("button", { name: `Hide ${panel}`, exact: true });
    const show = preview.getByRole("button", { name: `Show ${panel}`, exact: true });
    if (await hide.isVisible()) await hide.click();
    await expect(show).toBeVisible();
    const separator = preview.getByRole("separator", { name: divider, exact: true });
    await expect(separator).toHaveAttribute("aria-valuenow", "0");
    const root = separator.locator("..");
    await root.evaluate(async (element) => {
      await Promise.all(element.getAnimations().map((animation) => animation.finished));
    });

    await separator.click();
    await expect(show).toBeVisible();
    await startDividerDrag(page, separator, dx, dy);
    const releasedSize = await separator.evaluate(
      async (element, dimension: "height" | "width") => {
        await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
        const panelId = element.getAttribute("aria-controls")!.split(" ")[0]!;
        const panel = element.ownerDocument.getElementById(panelId)!;
        if (getComputedStyle(panel).visibility !== "visible") return 0;
        return Math.round(panel.getBoundingClientRect()[dimension]);
      },
      dx === 0 ? "height" : "width",
    );
    expect(releasedSize, "Closed divider drag must preview its panel before release").toBeGreaterThan(0);
    if (panel === "Bottom Panel") await expect(draft).toBeVisible();
    await expect(show).toBeVisible();
    await page.mouse.up();
    await expect(hide).toBeVisible();
    await expect(separator).toHaveAttribute("aria-valuenow", String(releasedSize));
  }

  const bottom = preview.getByRole("separator", { name: "Resize Secondary Panel", exact: true });
  const bottomSize = await bottom.getAttribute("aria-valuenow");
  await bottom.press("Home");
  await expect(bottom).toHaveAttribute("aria-valuenow", "0");
  await bottom.press("ArrowUp");
  await expect(bottom).toHaveAttribute("aria-valuenow", bottomSize!);
  await expect(draft).toHaveValue("Keep the unsaved bottom panel draft");

  await preview.getByRole("button", { name: "Enter Main fullscreen" }).click();
  for (const { divider } of panels) {
    await expect(preview.getByRole("separator", { name: divider, exact: true })).toBeHidden();
  }
});

test("closed panels keep the content flush with their edge", async ({ page }) => {
  const preview = await openCanvasPreview(page, bottomTabs);
  const panels = [
    { panel: "Sidenav", divider: "Resize sidenav", edge: "left" },
    { panel: "Side Panel", divider: "Resize Side Panel", edge: "right" },
    { panel: "Bottom Panel", divider: "Resize Secondary Panel", edge: "bottom" },
  ] as const;
  for (const { panel, divider, edge } of panels) {
    const hide = preview.getByRole("button", { name: `Hide ${panel}`, exact: true });
    if (await hide.isVisible()) await hide.click();
    const separator = preview.getByRole("separator", { name: divider, exact: true });
    await expect(separator).toHaveAttribute("aria-valuenow", "0");
    await expect
      .poll(() =>
        separator.evaluate((element, side) => {
          const contentId = element.getAttribute("aria-controls")!.split(" ")[1]!;
          const content = element.ownerDocument.getElementById(contentId)!.getBoundingClientRect();
          const root = element.parentElement!.getBoundingClientRect();
          const strip = element.getBoundingClientRect();
          return {
            gap: Math.round(Math.abs(content[side] - root[side])),
            thickness: Math.round(side === "bottom" ? strip.height : strip.width),
          };
        }, edge),
      )
      .toEqual({ gap: 0, thickness: 4 });
  }
});

test("reopen Side when the navigation divider shares its edge", async ({ page }) => {
  const preview = await openCanvasPreview(page, bottomTabs);
  await preview.locator('[data-workbench-region="sidenav"]').click({ button: "right" });
  await preview.getByRole("menuitem", { name: "Move panel to the right", exact: true }).click();
  await preview.getByRole("button", { name: "Hide Sidenav" }).click();

  const side = preview.getByRole("separator", { name: "Resize Side Panel", exact: true });
  await expect(side).toHaveAttribute("aria-valuenow", "0");
  await side.hover();
  await startDividerDrag(page, side, -350, 0);
  await page.mouse.up();

  await expect(preview.getByRole("button", { name: "Hide Side Panel" })).toBeVisible();
  await expect(preview.getByRole("button", { name: "Show Sidenav" })).toBeVisible();
});

test("preview the retained Side view after closing it from floating mode", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/pstdio-workbench/src/react/region/panel-arrangement.canvas.tsx#DetachedSide",
  );
  const draft = preview.getByRole("textbox", { name: "Retained draft" }).last();
  await draft.fill("Keep this floating draft");
  await preview.getByRole("button", { name: "Close Side Panel", exact: true }).click();
  const divider = preview.getByRole("separator", { name: "Resize Side Panel", exact: true });
  await expect(divider).toHaveAttribute("aria-valuenow", "0");
  await startDividerDrag(page, divider, -350, 0);
  const attached = preview.locator("[data-split-panel-content] [data-workbench-side-panel-host]");
  const attachedDraft = attached.locator('input[aria-label="Retained draft"]');
  await expect(attachedDraft).toBeVisible();
  await expect(attachedDraft).toHaveValue("Keep this floating draft");
  await page.mouse.up();
});

test("keep a closed divider closed after incidental input, Escape, or Main fullscreen", async ({ page }) => {
  const preview = await openCanvasPreview(page, bottomTabs);
  await preview.getByRole("button", { name: "Hide Sidenav" }).click();
  const divider = preview.getByRole("separator", { name: "Resize sidenav", exact: true });
  await expect(divider).toHaveAttribute("aria-valuenow", "0");

  await startDividerDrag(page, divider, 2, 0);
  await page.mouse.up();
  await expect(divider).toHaveAttribute("aria-valuenow", "0");

  await startDividerDrag(page, divider, 240, 0);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(divider).toHaveAttribute("aria-valuenow", "0");

  await startDividerDrag(page, divider, 240, 0);
  await page.keyboard.press("Alt+Shift+Z");
  await expect(divider).toBeHidden();
  await page.mouse.up();
  await page.keyboard.press("Alt+Shift+Z");
  await expect(divider).toHaveAttribute("aria-valuenow", "0");
});

test("cancel a closed divider drag when the available width changes", async ({ page }) => {
  const preview = await openCanvasPreview(page, bottomTabs);
  await preview.getByRole("button", { name: "Hide Sidenav" }).click();
  const divider = preview.getByRole("separator", { name: "Resize sidenav", exact: true });
  const root = divider.locator("..");
  await expect(divider).toHaveAttribute("aria-valuenow", "0");
  await startDividerDrag(page, divider, 240, 0);
  const previewWidth = () => root.evaluate((element) => parseFloat(element.style.getPropertyValue("--split-size")));
  await expect.poll(previewWidth).toBeGreaterThan(0);
  await root.evaluate((element) => {
    // Leave room for a divider and a small panel, but reduce its maximum below the preview width.
    element.style.flex = "0 0 400px";
    element.style.width = "400px";
  });
  await expect.poll(previewWidth).toBe(0);
  await page.mouse.up();
  await expect(divider).toHaveAttribute("aria-valuenow", "0");
});

test("cancel a floating iframe preview without disconnecting the live iframe", async ({ page }) => {
  await page.addInitScript(() => Reflect.deleteProperty(Element.prototype, "moveBefore"));
  const preview = await openCanvasPreview(
    page,
    "packages/pstdio-workbench/src/react/region/panel-arrangement.canvas.tsx#DetachedSide",
  );
  const floating = preview.getByTestId("workbench-side-panel-floating");
  await floating.locator("[data-workbench-side-panel-host]").evaluate((host) => {
    const iframe = document.createElement("iframe");
    iframe.srcdoc = '<input aria-label="Iframe draft">';
    host.append(iframe);
  });
  const draft = floating.frameLocator("iframe").getByRole("textbox", { name: "Iframe draft" });
  await draft.fill("Retained iframe input");
  await preview.getByRole("button", { name: "Close Side Panel", exact: true }).click();
  const divider = preview.getByRole("separator", { name: "Resize Side Panel", exact: true });
  await expect(divider).toHaveAttribute("aria-valuenow", "0");
  await startDividerDrag(page, divider, -350, 0);
  await expect(floating).toBeVisible();
  await expect(floating).toHaveAttribute("inert", "");
  await expect(draft).toHaveValue("Retained iframe input");
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(floating).toBeHidden();
  await expect(divider).toHaveAttribute("aria-valuenow", "0");
  await expect(draft).toHaveValue("Retained iframe input");
});
