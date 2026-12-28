import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

const canvas = "extensions/pst-agents/src/ui/activity-send.canvas.tsx#SlowDelivery";

test("sent messages show at once, in order and only once, while the field stays usable", async ({ page }) => {
  const preview = await openCanvasPreview(page, canvas);
  const composer = preview.getByRole("textbox", { name: /Message Supervisor/ });
  const prompts = preview.locator('[data-activity-part="prompt"]');
  await expect(prompts).toHaveCount(1);

  await composer.click();
  await page.keyboard.type("Check the docs");
  await page.keyboard.press("Enter");
  // The host takes 1.5 seconds to accept each message.
  await expect(prompts).toHaveCount(2, { timeout: 500 });
  await expect(prompts.last()).toContainText("Check the docs");
  await expect(preview.getByRole("status").filter({ hasText: "Starting" })).toBeVisible();
  await expect(composer).toHaveText("");

  await page.keyboard.type("Then the changelog");
  await page.keyboard.press("Enter");
  await expect(prompts).toHaveCount(3, { timeout: 500 });

  // Count on every frame: the saved message must replace the pending one, never join it.
  const most = await prompts.first().evaluate(async (element) => {
    const { document } = element.ownerDocument.defaultView!;
    let count = 0;
    const end = performance.now() + 5000;
    while (performance.now() < end) {
      count = Math.max(count, document.querySelectorAll('[data-activity-part="prompt"]').length);
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
    return count;
  });
  expect(most).toBe(3);
  await expect(prompts.nth(1)).toContainText("Check the docs");
  await expect(prompts.nth(2)).toContainText("Then the changelog");
  await expect(preview.getByRole("status").filter({ hasText: "Starting" })).toHaveCount(0);
});

test("a reply that cannot be sent returns to its field above newer text", async ({ page }) => {
  const preview = await openCanvasPreview(page, canvas);
  const reply = preview.getByRole("textbox", { name: /Leave a reply/ });
  const prompts = preview.locator('[data-activity-part="prompt"]');
  await reply.click();
  await page.keyboard.type("Please fail");
  await page.keyboard.press("Enter");
  await expect(prompts).toHaveCount(2, { timeout: 500 });
  await page.keyboard.type("Next question");
  await expect(preview.getByRole("alert")).toContainText("Supervisor is offline.");
  await expect(prompts).toHaveCount(1);
  await expect(reply).toContainText("Please fail");
  await expect(reply).toContainText("Next question");
});
