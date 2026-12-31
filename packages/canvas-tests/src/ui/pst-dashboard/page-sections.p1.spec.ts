import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

const canvas = "packages/pstdio-workbench/src/react/header/content-header.canvas.tsx";

// Critical: the row of sections must leave the rest of the page to the open section.
test("fills the page with the open section", async ({ page }) => {
  const preview = await openCanvasPreview(page, `${canvas}#Sections`);
  const sections = preview.locator('[data-view-tabs="cloud"]');
  const open = sections.getByRole("tabpanel");
  await expect(open).toHaveText("Usage");
  const whole = (await sections.boundingBox())!;
  const section = (await open.boundingBox())!;
  expect(section.height).toBeGreaterThan(whole.height * 0.8);
  await sections.getByRole("tab", { name: "Machines", exact: true }).click();
  await expect(open).toHaveText("Machines");
});

// Critical: the live page renders through a portal into Main's own panel.
test("unused space beside page sections moves Main without changing section", async ({ page }) => {
  const preview = await openCanvasPreview(page, `${canvas}#Sections`);
  const sections = preview.locator('[data-view-tabs="cloud"]');
  const usage = sections.getByRole("tab", { name: "Usage", exact: true });
  await expect(usage).toHaveAttribute("aria-selected", "true");
  const bounds = (await sections.boundingBox())!;
  const label = (await usage.boundingBox())!;
  const x = bounds.x + bounds.width * 0.75;
  const y = label.y + label.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 30, y, { steps: 4 });
  await expect(preview.locator("[data-workbench-panel-drag-shield]")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(usage).toHaveAttribute("aria-selected", "true");
});
