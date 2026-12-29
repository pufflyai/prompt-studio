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

const long = Array.from({ length: 30 }, (_, index) => `Line ${index + 1} of a long reply.`).join("\n\n");
for (const [example, text, ratio] of [
  ["ChangesAfterReply", "Reply about the tickets", 1],
  ["NewerChangesAfterReply", "Reply about the tickets", 1],
  ["OlderChangesAfterReply", "Reply about the tickets", 1],
  // Only part of this reply fits.
  ["ChangesAfterReply", long, 0.3],
] as const)
  test(`a reply stays in view when Planner changes load below it (${example}, ${text.length} characters)`, async ({
    page,
  }) => {
    const frame = await openCanvasPreview(page, `extensions/pst-agents/src/ui/activity-feed.canvas.tsx#${example}`);
    const reply = frame.getByRole("textbox", { name: /Leave a reply/ }).last();
    await reply.fill(text);
    await reply.press("Enter");
    const sent = frame
      .locator('[data-activity-part="prompt"]')
      .filter({ hasText: text.slice(0, 20) })
      .last();
    await expect(sent).toBeInViewport({ ratio });
    await expect(frame.getByText("created PS-20")).toBeAttached();
    // Wait past the list's own follow-up scrolling.
    await page.waitForTimeout(300);
    await expect(sent).toBeInViewport({ ratio });

    // Coming back from a conversation still opens Activity at its end.
    await frame.getByRole("button", { name: "Open a conversation" }).click();
    await frame.getByRole("button", { name: "All activity" }).click();
    await expect(frame.getByText("created PS-40")).toBeInViewport();
  });

for (const resume of ["button", "wheel"] as const)
  test(`Activity follows new changes again after the reader returns to the end (${resume})`, async ({ page }) => {
    const frame = await openCanvasPreview(
      page,
      "extensions/pst-agents/src/ui/activity-feed.canvas.tsx#ResumeAfterReply",
    );
    const reply = frame.getByRole("textbox", { name: /Leave a reply/ }).last();
    await reply.fill("Reply about the tickets");
    await reply.press("Enter");
    const sent = frame.locator('[data-activity-part="prompt"]').filter({ hasText: "Reply about the tickets" }).last();
    const jump = frame.getByRole("button", { name: "Scroll to latest" });
    await expect(jump).toBeVisible();
    if (resume === "button") await jump.click();
    else {
      await sent.hover();
      await page.mouse.wheel(0, 2000);
    }
    await expect(jump).toBeHidden();
    // The reply is still on screen, but the reader chose to follow the end.
    await expect(sent).toBeInViewport();
    await frame.getByRole("button", { name: "Load more changes" }).click();
    await expect(frame.getByText("created PS-40")).toBeInViewport();
  });
