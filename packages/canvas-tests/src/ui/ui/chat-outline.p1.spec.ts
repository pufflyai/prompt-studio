import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

// Keyboard navigation must reach an unmounted turn and release tail following.
test("jump to an earlier turn, then resize the conversation panel", async ({ page }) => {
  test.setTimeout(60_000);
  const preview = await openCanvasPreview(
    page,
    "packages/ui/examples/gallery/recipes/chat-panel.canvas.tsx#Width",
    "Conversation outline",
  );
  const rail = preview.getByRole("navigation", { name: "Conversation outline" });
  await expect(preview.getByRole("img", { name: "Message from Alex", exact: true })).toBeVisible();
  const first = rail.getByRole("button", { name: "Check build 1", exact: true });
  await expect(preview.locator('[data-chat-message-id="q-0"]')).toHaveCount(0);
  const last = rail.getByRole("button", { name: "Check build 240", exact: true });
  await expect(last).toHaveAttribute("aria-current", "location");
  await last.focus();
  const earliestRendered = Number(
    (await rail.getByRole("button").first().getAttribute("aria-label"))!.split(" ").at(-1),
  );
  const previous = rail.getByRole("button", { name: `Check build ${earliestRendered - 1}`, exact: true });
  await expect(previous).toHaveCount(0);
  for (let turn = 240; turn >= earliestRendered; turn--) await preview.locator(":focus").press("Shift+Tab");
  await expect(previous).toBeFocused();
  await previous.press("Home");
  await expect(first).toBeFocused();
  const latestRendered = Number((await rail.getByRole("button").last().getAttribute("aria-label"))!.split(" ").at(-1));
  const next = rail.getByRole("button", { name: `Check build ${latestRendered + 1}`, exact: true });
  await expect(next).toHaveCount(0);
  for (let turn = 1; turn <= latestRendered; turn++) await preview.locator(":focus").press("Tab");
  await expect(next).toBeFocused();
  await next.press("Home");
  await expect(first).toBeFocused();
  await expect(preview.getByRole("tooltip", { name: "Check build 1 Build 1 passed.", exact: true })).toBeVisible();
  await first.press("Enter");
  await expect(preview.locator('[data-chat-message-id="q-0"]')).toBeInViewport();
  const sender = preview.getByRole("button", { name: "Open session Release checks", exact: true });
  await expect(sender).toBeVisible();
  await sender.focus();
  const senderTooltip = preview.getByRole("tooltip", { name: "Release checks", exact: true });
  await expect(senderTooltip).toBeVisible();
  await expect(senderTooltip).toHaveText("Release checks");
  await sender.press("Enter");
  await expect(preview.getByLabel("Opened session")).toHaveText("release-checks");
  await expect(first).toHaveAttribute("aria-current", "location");
  await first.press("End");
  await expect(last).toBeFocused();
  await last.press("ArrowUp");
  const penultimate = rail.getByRole("button", { name: "Check build 239", exact: true });
  await expect(penultimate).toBeFocused();
  await penultimate.press("ArrowDown");
  await expect(last).toBeFocused();
  await last.press("Enter");
  await expect(preview.locator('[data-chat-message-id="a-239"]')).toBeInViewport();
  await expect(last).toHaveAttribute("aria-current", "location");
  // Simulate resizing the pane without moving focus to its resize control.
  const resize = preview.getByRole("button", { name: "Resize conversation" });
  await resize.evaluate((button) => (button as HTMLButtonElement).click());
  await expect(last).toBeInViewport();
  await expect(penultimate).toBeInViewport();
  await expect(last).toBeFocused();
  await resize.focus();
  const reply = preview.locator('[data-chat-message-id="a-239"]').getByText("Build 240 passed.", { exact: true });
  // Users can select text beside the rail. Previewing a turn must keep the reply in place.
  const textStart = () =>
    reply.evaluate((element) => {
      const text = element.ownerDocument.createRange();
      text.selectNodeContents(element);
      return text.getBoundingClientRect().left;
    });
  const replyStart = await textStart();
  const strip = await rail.evaluate((element, start) => {
    const { top, height, right } = element.getBoundingClientRect();
    const target = element.ownerDocument.elementFromPoint(start + 1, top + height / 2);
    return { right, blocksText: element.contains(target) };
  }, replyStart);
  expect(strip.blocksText).toBe(false);
  expect(strip.right).toBeLessThan(replyStart);
  await expect(rail).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(rail).toHaveCSS("border-right-width", "0px");
  await expect(rail).toHaveCSS("box-shadow", "none");
  await expect(last).toHaveCSS("height", "8px");
  // The scrollbar can intercept a turn hover while the narrow rail expands.
  await rail.hover();
  await rail.evaluate(async (element) => {
    await Promise.all(element.getAnimations().map((animation) => animation.finished));
  });
  await penultimate.hover();
  await expect(preview.getByRole("tooltip", { name: "Check build 239 Build 239 passed." })).toBeVisible();
  expect(await rail.evaluate((element) => element.getBoundingClientRect().right)).toBeGreaterThan(replyStart);
  await expect(rail).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(penultimate).toHaveCSS("height", "8px");
  expect(await textStart()).toBe(replyStart);
  await penultimate.click();
  await expect(preview.locator('[data-chat-message-id="q-238"]')).toBeInViewport();
  await penultimate.press("Home");
  await expect(first).toBeFocused();
  await expect(preview.getByRole("tooltip", { name: "Check build 1 Build 1 passed." })).toBeVisible();
  await first.press("Escape");
  await expect(preview.getByRole("tooltip")).toBeHidden();
  await first.press("Enter");
  await expect(preview.locator('[data-chat-message-id="q-0"]')).toBeInViewport();
  await expect(first).toHaveAttribute("aria-current", "location");

  await rail.hover();
  const thumb = rail.locator('[data-part="thumb"]');
  await thumb.hover();
  const thumbBounds = (await thumb.boundingBox())!;
  const viewport = rail.locator('[data-part="viewport"]');
  const beforeScroll = await viewport.evaluate((element) => element.scrollTop);
  await page.mouse.down();
  try {
    await page.mouse.move(thumbBounds.x + thumbBounds.width / 2, thumbBounds.y + 42, { steps: 6 });
    await expect(rail).toBeVisible();
    await expect.poll(() => viewport.evaluate((element) => element.scrollTop)).toBeGreaterThan(beforeScroll);
  } finally {
    await page.mouse.up();
  }

  await preview.getByRole("button", { name: "Resize conversation" }).click();
  await expect(rail).toBeVisible();
  await expect(first).toBeInViewport();
});

test("select each original turn and report its message IDs when repeated prompts share a row", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/ui/examples/gallery/recipes/chat-panel.canvas.tsx#Width",
    "Conversation outline",
  );
  await preview.getByRole("button", { name: "Show repeated prompts" }).click();
  const rail = preview.getByRole("navigation", { name: "Conversation outline" });
  const turns = rail.getByRole("button", { name: "Check for available work.", exact: true });
  await expect(turns).toHaveCount(2);
  const first = turns.nth(0);
  const retry = turns.nth(1);
  await expect(first).toHaveAttribute("aria-current", "location");
  await expect(first).toHaveCSS("height", "8px");
  await first.focus();
  await first.press("ArrowDown");
  await expect(retry).toBeFocused();
  await retry.press("Enter");
  await expect(retry).toHaveAttribute("aria-current", "location");
  await expect(first).not.toHaveAttribute("aria-current", "location");
  await expect(preview.locator('[data-chat-message-id="poll-0"]')).toBeInViewport();
  await expect(preview.locator('[data-chat-message-id="poll-1"]')).toHaveCount(0);
  const visible = preview.getByTestId("visible-message-ids");
  for (const id of ["poll-0", "poll-1", "error-0", "error-1"]) {
    await expect(visible).toContainText(id);
  }
});

test("scale turn spacing with the root font while keeping virtual rows aligned", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/ui/examples/gallery/recipes/chat-panel.canvas.tsx#Width",
    "Conversation outline",
  );
  const rail = preview.getByRole("navigation", { name: "Conversation outline" });
  const last = rail.getByRole("button", { name: "Check build 240", exact: true });
  await expect(last).toBeInViewport();
  await rail.evaluate((element) => {
    element.ownerDocument.documentElement.style.fontSize = "20px";
  });
  await expect(last).toHaveCSS("height", "5px");
  await preview.getByRole("button", { name: "Resize conversation" }).click();
  await expect(last).toHaveCSS("height", "10px");
  await expect(last).toBeInViewport();
  await last.press("ArrowUp");
  const previous = rail.getByRole("button", { name: "Check build 239", exact: true });
  await expect(previous).toBeFocused();
  expect(await previous.evaluate((entry) => entry.getBoundingClientRect().bottom)).toBeCloseTo(
    await last.evaluate((entry) => entry.getBoundingClientRect().top),
  );
});

test.describe("touch navigation", () => {
  test.use({ hasTouch: true });

  test("jumps directly to a turn in the narrow outline", async ({ page }) => {
    const preview = await openCanvasPreview(
      page,
      "packages/ui/examples/gallery/recipes/chat-panel.canvas.tsx#Width",
      "Conversation outline",
    );
    await preview.getByRole("button", { name: "Resize conversation" }).tap();
    await preview.getByRole("button", { name: "Show repeated prompts" }).tap();
    const rail = preview.getByRole("navigation", { name: "Conversation outline" });
    const retry = rail.getByRole("button", { name: "Check for available work.", exact: true }).last();
    await expect(retry).toHaveCSS("height", "24px");
    await retry.tap();
    await expect(retry).toHaveAttribute("aria-current", "location");
  });
});
