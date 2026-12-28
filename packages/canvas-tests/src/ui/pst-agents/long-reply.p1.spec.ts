import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

const canvas = "extensions/pst-agents/src/ui/supervisor.canvas.tsx";

test("a long reply expands and collapses in place without moving the reader", async ({ page }) => {
  const preview = await openCanvasPreview(page, `${canvas}#LongReply`);
  const ending = preview.getByText("All 24 can merge today.");
  const more = preview.getByRole("button", { name: "Show more" });
  await expect(more).toHaveCount(1);
  await expect(ending).toHaveCount(0);

  const start = preview.getByText("I checked every open pull request.");
  // Focusing the button scrolls it into view. Only the expansion itself must leave the reader in place.
  await more.focus();
  const before = await start.boundingBox();
  await more.press("Enter");
  await expect(ending).toBeAttached();
  const after = await start.boundingBox();
  expect(Math.abs(after!.y - before!.y)).toBeLessThan(2);

  const less = preview.getByRole("button", { name: "Show less" });
  await expect(less).toBeFocused();
  await less.scrollIntoViewIfNeeded();
  await less.press("Enter");
  await expect(ending).toHaveCount(0);
  await expect(more).toBeFocused();
  await expect(more).toBeInViewport();
});

test("a reply that cannot load keeps its start and offers another try", async ({ page }) => {
  const preview = await openCanvasPreview(page, `${canvas}#LongReplyUnavailable`);
  await preview.getByRole("button", { name: "Show more" }).click();
  await expect(preview.getByRole("alert")).toHaveText("Could not load the full message. Try again.");
  await expect(preview.getByText("I checked every open pull request.")).toBeVisible();
  await expect(preview.getByRole("button", { name: "Show more" })).toBeEnabled();
});
