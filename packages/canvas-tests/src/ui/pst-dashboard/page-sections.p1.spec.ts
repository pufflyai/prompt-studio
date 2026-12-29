import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

const canvas = "packages/pstdio-workbench/src/react/header/page-sections.canvas.tsx";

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
