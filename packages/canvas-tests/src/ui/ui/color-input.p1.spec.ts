import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

// Critical: leaving the color field closes its popup without stealing focus from the next field.
test("color selection stays in the field after the picker is dismissed", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/ui/src/components/param-editor/inputs/color-input.canvas.tsx#ClosesOnBlur",
  );
  const input = preview.getByRole("textbox", { name: "Theme Color", exact: true });
  await input.fill("#336699");
  await input.press("Enter");
  await expect(input).toHaveValue("#336699");
  await preview.getByRole("button", { name: "Choose theme color", exact: true }).click();
  const picker = preview.getByRole("dialog", { name: "Choose theme color", exact: true });
  await expect(picker).toBeVisible();
  const next = preview.getByRole("button", { name: "Next field", exact: true });
  await next.click();
  await expect(picker).toBeHidden();
  await expect(next).toBeFocused();
  await expect(input).toHaveValue("#336699");
});
