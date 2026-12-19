import { expect, type Locator, type Page } from "@playwright/test";
import { isSessionChatAction, sessionChatActionRoute } from "../helpers/session-chat-actions";

const startQueuedDrag = async (page: Page, source: Locator) => {
  const grip = source.getByRole("button", { name: /Drag queued follow-up/ });
  await expect(grip).toBeEnabled();
  // Dismissing the editor can move the queue. Hit-test a stable grip before pressing.
  await grip.hover();
  const handle = (await grip.boundingBox())!;
  await page.mouse.down();
  await page.mouse.move(handle.x + handle.width / 2 + 8, handle.y + handle.height / 2);
  await expect(source).toHaveAttribute("data-drag-source", "true");
};

const dropPosition = { before: 0.125, combine: 0.5, after: 0.875 } as const;
type DropTarget = keyof typeof dropPosition;

export const expectQueuedInsertion = async (
  page: Page,
  destination: Locator,
  originalY: number,
  target: "before" | "after",
) => {
  await expect(page.locator("[data-ui-scope] [data-drag-image]")).toBeVisible();
  const direction = target === "before" ? 1 : -1;
  await expect
    .poll(async () => {
      const moved = await destination.boundingBox();
      return moved ? direction * (moved.y - originalY) : 0;
    })
    .toBeGreaterThan(0);
  await expect(destination).toHaveAttribute("data-combine-target", "false");
};

const dropQueuedRow = async (page: Page, destination: Locator, target: DropTarget) => {
  const box = (await destination.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height * dropPosition[target], {
    steps: 5,
  });
  if (target === "combine") await expect(destination).toHaveAttribute("data-combine-target", "true");
  else await expectQueuedInsertion(page, destination, box.y, target);
  await page.mouse.up();
};

const dragQueuedRow = async (page: Page, source: Locator, destination: Locator, target: DropTarget) => {
  await startQueuedDrag(page, source);
  await dropQueuedRow(page, destination, target);
};

const waitForQueueChange = (
  page: Page,
  operation: "move" | "remove",
  gesture?: { source: string; target: string; placement: "before" | "after" },
) =>
  page.waitForResponse((response) => {
    const request = response.request();
    if (!isSessionChatAction(request, "queue")) return false;
    const action = request.postDataJSON().params.action;
    return (
      action.operation === operation &&
      (!gesture ||
        (action.item.prompt === gesture.source &&
          action.target?.prompt === gesture.target &&
          action.placement === gesture.placement))
    );
  });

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
  const reordered = waitForQueueChange(page, "move");
  const removed = waitForQueueChange(page, "remove");
  void reordered.catch(() => undefined);
  void removed.catch(() => undefined);
  try {
    await dragQueuedRow(page, rows.filter({ hasText: "First" }), rows.filter({ hasText: "Second" }), "combine");
    await expect(combined).toBeVisible();
    await expect(rows).toHaveCount(2);
    await started.promise;
    await dragQueuedRow(page, rows.filter({ hasText: "Other" }), combined, "before");
    await expect(rows.first()).toContainText("Other");
    await combined.hover();
    await combined.getByRole("button", { name: "Remove queued follow-up" }).click();
    await expect(rows).toHaveCount(1);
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
  expect(await (await removed).json()).toMatchObject({
    outcome: { ok: true, value: { snapshot: { queuedFollowUps: [{ prompt: "Other" }] } } },
  });
};

export const expectPackagedQueueReorderDuringAcknowledgement = async (page: Page) => {
  const held = Promise.withResolvers<void>();
  let holding = true;
  const route: Parameters<Page["route"]>[1] = async (intercepted) => {
    const request = intercepted.request();
    if (holding && isSessionChatAction(request, "queue") && request.postDataJSON().params.action.operation === "move") {
      holding = false;
      await held.promise;
    }
    await intercepted.continue();
  };
  await page.route(sessionChatActionRoute, route);
  const rows = page.locator("[data-queued-follow-up-id]").filter({ visible: true });
  const row = (text: string) =>
    rows.filter({ has: page.getByRole("button", { name: `Edit queued message: ${text}`, exact: true }) });
  const firstSlot = (await rows.first().getAttribute("data-queued-follow-up-id"))!;
  try {
    await dragQueuedRow(page, row("Second"), row("First"), "before");
    await expect(rows.first()).toContainText("Second");
    await startQueuedDrag(page, row("First"));
    held.resolve();
    // The slot IDs change while this second drag is active.
    await expect(rows.first()).toHaveAttribute("data-queued-follow-up-id", firstSlot);
    await expect(rows.first()).toContainText("Second");
    const moved = waitForQueueChange(page, "move", { source: "First", target: "Other", placement: "after" });
    void moved.catch(() => undefined);
    await dropQueuedRow(page, row("Other"), "after");
    expect(await (await moved).json()).toMatchObject({
      outcome: {
        ok: true,
        value: { snapshot: { queuedFollowUps: [{ prompt: "Second" }, { prompt: "Other" }, { prompt: "First" }] } },
      },
    });
    await expect(rows.last()).toContainText("First");
    await expect(rows.first()).toHaveAttribute("data-queued-follow-up-id", firstSlot);

    const restored = waitForQueueChange(page, "move", { source: "First", target: "Second", placement: "before" });
    void restored.catch(() => undefined);
    await dragQueuedRow(page, row("First"), row("Second"), "before");
    expect(await (await restored).json()).toMatchObject({
      outcome: {
        ok: true,
        value: { snapshot: { queuedFollowUps: [{ prompt: "First" }, { prompt: "Second" }, { prompt: "Other" }] } },
      },
    });
  } finally {
    held.resolve();
    await page.unroute(sessionChatActionRoute, route);
  }
};
