import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

// Critical: pending project data and its newest transfers stay reachable, with no unexplained Retry.
test("Cloud details lists pending project data and expands a source to its newest files first", async ({ page }) => {
  const frame = await openCanvasPreview(page, "extensions/pstdio-cloud/src/sync-activity.canvas.tsx#DownloadDetails");
  await expect(frame.getByRole("treeitem", { name: /Project information/ })).toBeVisible();
  await expect(frame.getByRole("button", { name: /Retry/ })).toHaveCount(0);
  await frame.getByRole("button", { name: "Downloading", exact: true }).click();
  await expect(frame.getByRole("progressbar", { name: "9%" })).toBeVisible();
  await frame.getByRole("treeitem", { name: /Sessions/ }).click();
  const draft = frame.getByRole("treeitem", { name: /draft-draft\.json/ });
  const older = frame.getByRole("treeitem", { name: /older-transcript\.json/ });
  await expect(draft).toContainText("9%");
  await expect(older).toBeVisible();
  const [draftBox, olderBox] = [await draft.boundingBox(), await older.boundingBox()];
  expect(draftBox!.y).toBeLessThan(olderBox!.y);
});
