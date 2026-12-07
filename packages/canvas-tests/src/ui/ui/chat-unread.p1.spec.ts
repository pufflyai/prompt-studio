import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

test("chat shows new arrivals and workspace activity while the reader is above the tail", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/ui/src/components/chat-ui/components/chat-panel-working-indicator.canvas.tsx#UnreadWhileWorking",
  );
  const log = preview.getByRole("log");
  const viewport = log.locator(':scope > [data-scope="scroll-area"] > [data-part="viewport"]');
  const workspace = preview.locator(".ps-chat-composer__workspace [data-workspace-chat-activity]");
  const latest = preview.getByRole("button", { name: "Scroll to latest message" });
  const separator = log.getByRole("separator", { name: "New messages" });
  await expect(log.getByText(/^Review note 10\./)).toBeInViewport();
  await expect(workspace).toHaveCount(0);

  await viewport.hover();
  await page.mouse.wheel(0, -30);
  await expect(workspace).toHaveCount(1);
  await expect(preview.getByRole("status")).toHaveCount(1);

  await page.mouse.wheel(0, -180);
  await expect(latest).toBeVisible();
  const readingAt = await viewport.evaluate((element) => element.scrollTop);
  await preview.getByRole("button", { name: "Append reply" }).click();
  await preview.getByRole("button", { name: "Append commands" }).click();
  await expect.poll(() => viewport.evaluate((element) => element.scrollTop)).toBe(readingAt);
  await expect(separator.locator("..")).toContainText("New reply 1");
  await expect(separator).toHaveText("New");

  await latest.click();
  await expect(log.getByRole("button", { name: "Tool details. Thinking…" })).toBeInViewport();
  await expect(separator).toHaveCount(0);
  await expect(workspace).toHaveCount(0);
});
