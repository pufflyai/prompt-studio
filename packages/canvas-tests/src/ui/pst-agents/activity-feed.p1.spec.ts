import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

// Planner changes follow the conversation that started last, so the end of the list can be far from its replies.
test("a reply stays in view above later Planner changes, and a new conversation shows at the end", async ({ page }) => {
  const frame = await openCanvasPreview(
    page,
    "extensions/pst-agents/src/ui/activity-feed.canvas.tsx#ReplyAboveChanges",
  );
  const replies = frame.getByRole("textbox", { name: /Leave a reply/ });
  for (const [index, text] of ["Reply to the plan", "Reply about the tickets"].entries()) {
    await replies.nth(index).fill(text);
    await replies.nth(index).press("Enter");
    // A conversation's card also carries the attribute, so take the innermost match.
    const sent = frame.locator('[data-activity-part="prompt"]').filter({ hasText: text }).last();
    await expect(sent).toBeInViewport({ ratio: 1 });
    // Wait past the list's own follow-up scrolling.
    await page.waitForTimeout(300);
    await expect(sent).toBeInViewport({ ratio: 1 });
  }
  const composer = frame.getByRole("textbox", { name: /Message Supervisor/ });
  await composer.fill("Start something new");
  await composer.press("Enter");
  await expect(frame.locator('[data-activity-part="prompt"]').last()).toContainText("Start something new");
  await expect(frame.locator('[data-activity-part="prompt"]').last()).toBeInViewport({ ratio: 1 });
});
