import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

// Critical risk: a narrow Activity panel hides a thread's linked work, or opening it replaces the conversation.
test("a Supervisor thread opens its linked preview beside the conversation in a narrow panel", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "extensions/pst-agents/src/ui/supervisor.canvas.tsx#Activity",
    undefined,
    480,
  );
  const thread = preview.locator('article[data-activity-item="first"]');
  const links = thread.getByRole("group", { name: "Linked resources" });
  await expect(links.getByRole("button")).toHaveText([
    "PS-148 Keep list icons on one row",
    "Fix icons in narrow lists",
    "Narrow ticket list",
  ]);
  const [group, card] = await Promise.all([links.boundingBox(), thread.boundingBox()]);
  expect(group!.x + group!.width).toBeLessThanOrEqual(card!.x + card!.width);

  await links.getByRole("button", { name: "Preview: Narrow ticket list" }).press("Enter");
  await expect(preview.getByText("The preview opens here, beside Activity.")).toBeVisible();
  await expect(links).toBeVisible();
});
