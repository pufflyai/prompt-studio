import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

test("keeps the preceding tool call visible when a queued message is sent mid-turn", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/ui/examples/gallery/recipes/chat-questions.canvas.tsx#QueuedConversation",
    "Inline editor",
  );
  const transcript = preview.getByRole("log");
  await transcript.getByRole("button", { name: "Show tool details", exact: true }).click();
  const command = transcript.getByText("git status", { exact: true });
  await expect(command).toBeVisible();

  const handle = preview.getByRole("button", { name: "Drag queued follow-up 1", exact: true });
  const source = await handle.boundingBox();
  expect(source).not.toBeNull();
  const x = source!.x + source!.width / 2;
  const y = source!.y + source!.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y - 10);
  const sendNow = preview.locator("[data-queue-send-now]");
  await expect(sendNow).toBeVisible();
  const target = await sendNow.boundingBox();
  expect(target).not.toBeNull();
  await page.mouse.move(target!.x + target!.width / 2, target!.y + target!.height / 2, { steps: 8 });
  await expect(sendNow).toHaveAttribute("data-targeted", "true");
  await expect(preview.locator("[data-drag-image]")).toBeHidden();
  await page.mouse.up();

  await expect(transcript.getByText("Queued message 1", { exact: true })).toBeVisible();
  await expect(command).toBeVisible();
});

test("queued messages move with the handle and make room before release", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/ui/examples/gallery/recipes/chat-questions.canvas.tsx#QueuedConversation",
    "Inline editor",
  );
  const rows = preview.locator("[data-queued-follow-up-id]");
  const handle = preview.getByRole("button", { name: "Drag queued follow-up 1", exact: true });
  const start = (await handle.boundingBox())!;
  const second = (await rows.nth(1).boundingBox())!;
  const x = start.x + start.width / 2;
  await page.mouse.move(x, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(x, second.y + second.height - 2, { steps: 10 });
  const lifted = preview.locator("[data-drag-image]");
  await expect(lifted).toContainText("Queued message 1");
  await expect.poll(async () => (await lifted.boundingBox())!.y).toBeGreaterThan(second.y);
  await expect.poll(async () => (await rows.nth(1).boundingBox())!.y).toBeLessThan(second.y - second.height / 2);
  await page.mouse.up();
  await expect(rows.first()).toContainText("Queued message 2");
  await expect(rows.nth(1)).toContainText("Queued message 1");
});

test("combining queued messages keeps the destination prompt visible", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/ui/examples/gallery/recipes/chat-questions.canvas.tsx#QueuedConversation",
    "Inline editor",
  );
  const rows = preview.locator("[data-queued-follow-up-id]");
  const handle = preview.getByRole("button", { name: "Drag queued follow-up 1", exact: true });
  const start = (await handle.boundingBox())!;
  const second = (await rows.nth(1).boundingBox())!;
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(second.x + second.width / 2, second.y + second.height / 2, { steps: 10 });
  await expect(rows.nth(1)).toContainText("Release to combine");
  await expect(preview.locator("[data-drag-image]")).toBeHidden();
  await page.mouse.up();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("Queued message 1");
  await expect(rows.first()).toContainText("Queued message 2");
});
