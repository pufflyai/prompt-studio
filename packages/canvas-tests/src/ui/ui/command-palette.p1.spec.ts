import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

const canvas = "packages/ui/src/components/command-palette/palette.canvas.tsx";

test("Escape clears the palette query before dismissing the dialog", async ({ page }) => {
  const preview = await openCanvasPreview(page, canvas + "#AsyncResults");
  const dialog = preview.getByRole("dialog", { name: "Command palette" });
  const geometry = await dialog.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    return {
      width: rect.width,
      expectedWidth: Math.min(44 * rem, window.innerWidth - 2 * rem),
      offsetX: rect.left - (window.innerWidth - rect.width) / 2,
      offsetY: rect.top - (window.innerHeight - rect.height) / 2,
    };
  });
  expect(Math.abs(geometry.width - geometry.expectedWidth)).toBeLessThan(2);
  expect(Math.abs(geometry.offsetX)).toBeLessThan(2);
  expect(Math.abs(geometry.offsetY)).toBeLessThan(2);
  const input = dialog.getByRole("textbox");
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await preview.getByRole("button", { name: "Open palette", exact: true }).click();
  await expect(input).toBeFocused();
  await input.fill("arch");
  await expect(dialog.getByText("Architecture overview", { exact: true })).toBeVisible();
  await input.press("Escape");
  await expect(input).toHaveValue("");
  await expect(dialog.getByText("Introduction", { exact: true })).toBeVisible();
  await input.press("Escape");
  await expect(dialog).toBeHidden();
});

test("full-screen navigation leaves focus on the dialog and fills its frame", async ({ page }) => {
  const preview = await openCanvasPreview(page, canvas + "#FullScreenNavigation");
  const dialog = preview.getByRole("dialog", { name: "Command palette" });
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await preview.getByRole("button", { name: "Open palette", exact: true }).click();
  await expect(dialog).toBeFocused();
  expect(await dialog.evaluate((el) => Math.abs(el.getBoundingClientRect().height - window.innerHeight))).toBeLessThan(
    2,
  );
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(dialog).toBeHidden();
});
