import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

// Critical: a recorded failure must remain readable as conversation history.
test("recorded conversation errors fill their message width and cannot be dismissed", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/ui/src/components/chat-ui/components/message-parts-renderer.canvas.tsx#ErrorParts",
  );
  const errors = preview.getByRole("alert");
  await expect(errors).toHaveCount(5);
  for (const error of await errors.all()) {
    await expect(error.getByRole("button", { name: "Dismiss", exact: true })).toHaveCount(0);
    await expect(error.getByRole("button", { name: "Copy error message", exact: true })).toBeVisible();
    const dimensions = await error.evaluate((element) => ({
      width: element.getBoundingClientRect().width,
      parent: element.parentElement!.getBoundingClientRect().width,
    }));
    expect(Math.abs(dimensions.parent - dimensions.width)).toBeLessThanOrEqual(1);
  }
  await page.keyboard.press("Escape");
  await expect(errors).toHaveCount(5);
});

test("temporary action errors remain dismissible", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/ui/src/components/primitives/alert.canvas.tsx#Actions",
    "Statuses",
  );
  const error = preview.getByRole("alert");
  await expect(error).toBeVisible();
  await error.getByRole("button", { name: "Dismiss", exact: true }).click();
  await expect(error).toHaveCount(0);
});
