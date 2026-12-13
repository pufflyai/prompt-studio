import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

test("the project picker focuses search and lets the keyboard open a filtered project", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/pstdio-dashboard/src/modules/projects/components/project-selection.canvas.tsx#Browser",
  );
  const picker = preview.getByRole("dialog", { name: "Projects", exact: true });
  await picker.getByRole("option", { name: "Design", exact: true }).click();
  await expect(picker).toBeHidden();
  await preview.getByRole("button", { name: "Switch project", exact: true }).click();
  const search = picker.getByLabel("Search projects...");
  await expect(search).toBeFocused();
  await page.keyboard.type("Studio");
  await expect(picker.getByRole("option")).toHaveCount(2);
  const studio = picker.getByRole("option", { name: "Studio", exact: true });
  const docs = picker.getByRole("option", { name: "Studio Docs", exact: true });
  await page.keyboard.press("ArrowDown");
  await expect(studio).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowDown");
  await expect(docs).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowUp");
  await expect(studio).toHaveAttribute("aria-selected", "true");
  await expect(search).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(picker).toBeHidden();
  await expect(preview.getByRole("banner", { name: "App header" }).getByText("Studio", { exact: true })).toBeVisible();
});

for (const [field, frame] of [
  ["project", "TemplateAndResourceDropdowns"],
  ["resource", "MixedResourceChoices"],
]) {
  test(`a form's ${field} selector focuses search and visibly highlights the arrow-key choice`, async ({ page }) => {
    const preview = await openCanvasPreview(
      page,
      `packages/pstdio-dashboard/src/shared/command-params/dashboard-param-field.canvas.tsx#${frame}`,
    );
    await preview.getByRole("button", { name: `Select ${field}`, exact: true }).click();
    const search = preview.getByRole("textbox", { name: `Search ${field}…` });
    await expect(search).toBeFocused();
    await page.keyboard.type("Prompt Studio");
    const studio = preview.getByRole("menuitem", { name: "Prompt Studio", exact: true });
    const docs = preview.getByRole("menuitem", { name: "Prompt Studio Docs", exact: true });
    await page.keyboard.press("ArrowDown");
    await expect(studio).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await studio.hover();
    await page.keyboard.press("ArrowDown");
    await expect(docs).toHaveAttribute("data-highlighted", "");
    await expect(docs).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expect(studio).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await page.keyboard.press("Enter");
    await expect(preview.getByRole("button", { name: "Prompt Studio Docs", exact: true })).toBeVisible();
  });
}
