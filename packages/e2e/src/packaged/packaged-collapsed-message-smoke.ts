import { expect, type Locator, type Page } from "@playwright/test";

export const expectPackagedCollapsedMessage = async (page: Page, editor: Locator) => {
  const viewport = page.viewportSize()!;
  await page.setViewportSize({ width: 600, height: 800 });
  const prompt =
    "Please review the release checklist and explain each remaining risk. Include the current status, the responsible owner, the next action, and the validation evidence for every item. Keep the summary useful for someone who has not read the source code.";
  await editor.fill(prompt);
  await editor.press("Enter");
  // Read the saved turn after it replaces the temporary submission in the conversation.
  await expect(page.getByText(`Fake Agent: follow-up "${prompt}"`, { exact: true })).toBeVisible();
  // The transcript keeps the message at full length; only the copy pinned once it scrolls past the top is shortened.
  await page.setViewportSize({ width: 600, height: 480 });
  const message = page.locator('[data-chat-message-list-item="user"]').filter({ hasText: prompt }).last();
  await message.evaluate((node) => {
    const viewport = node.closest('[data-scope="scroll-area"][data-part="viewport"]')!;
    viewport.dispatchEvent(new WheelEvent("wheel", { deltaY: -100, bubbles: true }));
    viewport.scrollTop += node.getBoundingClientRect().top - viewport.getBoundingClientRect().top + 24;
  });
  const pinned = page.locator("[data-chat-sticky-user-message]").filter({ visible: true });
  const more = pinned.getByRole("button", { name: "Show more", exact: true }).last();
  await expect(more).toBeVisible();
  const bubble = more.locator("xpath=ancestor::div[contains(@class, 'ai-message__content')]");
  const contentOverlapsControls = await bubble.evaluate((node) => {
    const footer = node.lastElementChild!;
    const content = node.querySelector("[data-sticky-user-message-content]")!;
    return content.getBoundingClientRect().bottom > footer.getBoundingClientRect().top;
  });
  expect(contentOverlapsControls).toBe(false);
  await more.click();
  const less = pinned.getByRole("button", { name: "Show less", exact: true }).last();
  await expect(less).toBeVisible();
  const expandedBubble = less.locator("xpath=ancestor::div[contains(@class, 'ai-message__content')]");
  await expect(expandedBubble.locator('[data-sticky-user-message-content="expanded"]')).toHaveAttribute(
    "data-scope",
    "scroll-area",
  );
  await less.click();
  await expect(more).toBeVisible();
  await page.setViewportSize(viewport);
};
