import { expect, type Locator, type Page } from "@playwright/test";
import { isSessionChatAction, sessionChatActionRoute } from "../helpers/session-chat-actions";

const dragQueuedRow = async (page: Page, source: Locator, destination: Locator, target: "before" | "combine") => {
  const grip = source.getByRole("button", { name: /Drag queued follow-up/ });
  await expect(grip).toBeEnabled();
  const handle = (await grip.boundingBox())!;
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(handle.x + handle.width / 2 + 8, handle.y + handle.height / 2);
  await expect(source).toHaveAttribute("data-drag-source", "true");
  const box = (await destination.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height * (target === "combine" ? 0.5 : 0.125), {
    steps: 5,
  });
  if (target === "combine") await expect(destination).toHaveAttribute("data-combine-target", "true");
  else await expect(destination.locator(':scope > [aria-hidden="true"]')).toBeVisible();
  await page.mouse.up();
};

export const expectPackagedQueuedCombine = async (page: Page) => {
  const held = Promise.withResolvers<void>();
  const started = Promise.withResolvers<void>();
  await page.route(sessionChatActionRoute, async (route) => {
    const request = route.request();
    if (isSessionChatAction(request, "queue") && request.postDataJSON().params.action.operation === "combine") {
      started.resolve();
      await held.promise;
    }
    await route.continue();
  });
  const rows = page.locator("[data-queued-follow-up-id]").filter({ visible: true });
  const combined = rows.filter({ hasText: /First\s+Second/ });
  const reordered = page.waitForResponse((response) => {
    const request = response.request();
    return isSessionChatAction(request, "queue") && request.postDataJSON().params.action.operation === "move";
  });
  void reordered.catch(() => undefined);
  try {
    await dragQueuedRow(page, rows.filter({ hasText: "First" }), rows.filter({ hasText: "Second" }), "combine");
    await expect(combined).toBeVisible();
    await expect(rows).toHaveCount(2);
    await started.promise;
    await dragQueuedRow(page, rows.filter({ hasText: "Other" }), combined, "before");
    await expect(rows.first()).toContainText("Other");
  } finally {
    held.resolve();
  }
  expect(await (await reordered).json()).toMatchObject({
    outcome: {
      ok: true,
      value: { snapshot: { queuedFollowUps: [{ prompt: "Other" }, { prompt: "First\n\nSecond" }] } },
    },
  });
};
