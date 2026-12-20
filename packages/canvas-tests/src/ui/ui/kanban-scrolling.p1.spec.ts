import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

// Critical: a visible column can have matching cards even when the first page contains none of them.
test("the board loads successive pages for an empty column and keeps focus during continuation", async ({ page }) => {
  const preview = await openCanvasPreview(page, "packages/ui/examples/gallery/recipes/kanban.canvas.tsx#PagedBoard");
  const todo = preview.getByTestId("board-column-todo");
  const first = todo.getByRole("button", { name: "Card 175", exact: true });
  await expect(first).toBeVisible();
  await expect(todo.getByRole("button", { name: /load more/i })).toHaveCount(0);
  await first.focus();
  await first.press("End");
  await expect(todo.getByRole("button", { name: "Card 200", exact: true })).toBeVisible();
  const previousLast = todo.getByRole("button", { name: "Card 199", exact: true });
  await expect(previousLast).toBeFocused();
  await expect(previousLast).toBeInViewport();
});

test("list continuation shows skeletons inside the group with unloaded rows", async ({ page }) => {
  const preview = await openCanvasPreview(page, "packages/ui/examples/gallery/recipes/kanban.canvas.tsx#PagedBoard");
  const todo = preview.getByTestId("board-column-todo");
  await expect(todo.getByRole("button", { name: "Card 175", exact: true })).toBeVisible();
  const display = preview.getByRole("button", { name: "Display settings", exact: true });
  await display.click();
  await preview.getByRole("button", { name: "List", exact: true }).click();
  await display.click();

  const list = preview.locator('[aria-label="Collection list"]');
  await list.evaluate((viewport) => {
    viewport.scrollTop = 650;
  });
  const skeletons = list.getByRole("status", { name: "Loading more items in Todo" });
  await expect(skeletons).toBeInViewport();
  await expect(list.getByRole("status")).toHaveCount(1);
  await expect(list.getByRole("option", { name: "Card 200", exact: true })).toBeInViewport();
  await expect(skeletons).toHaveCount(0);
});

// Critical: changing the rendering strategy must keep the last card reachable by keyboard.
test("board keyboard navigation reaches the last card before and after resizing", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/ui/examples/gallery/recipes/kanban.canvas.tsx#ColumnScrolling",
    "Overflowing cards",
  );
  const first = preview.getByRole("button", { name: /^Ticket 1\./ });
  const last = preview.getByRole("button", { name: /^Ticket 60\./ });
  await first.focus();
  await first.press("End");
  await expect(last).toBeFocused();
  await expect(last).toBeInViewport();

  await preview.getByRole("button", { name: "Show 40 cards", exact: true }).click();
  const smallLast = preview.getByRole("button", { name: /^Ticket 40\./ });
  await first.focus();
  await first.press("End");
  await expect(smallLast).toBeFocused();
  await expect(smallLast).toBeInViewport();

  await preview.getByRole("button", { name: "Keep one card", exact: true }).click();
  await expect(first).toBeInViewport();
  await expect(preview.getByTestId("renderer-card")).toHaveCount(1);
});

test("dragging a clipped card supplies its full size and content to the browser", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/ui/examples/gallery/recipes/kanban.canvas.tsx#ColumnScrolling",
    "Overflowing cards",
  );
  const card = preview.getByTestId("renderer-card").first();
  await expect(card).toBeVisible();
  const captured = await card.evaluate((element) => {
    const column = element.closest<HTMLElement>("[data-board-column-viewport]")!;
    column.scrollTop = element.getBoundingClientRect().height / 2;
    const bounds = element.getBoundingClientRect();
    const dataTransfer = new DataTransfer();
    let image: { width: number; height: number; text: string | null; inBody: boolean } | undefined;
    dataTransfer.setDragImage = (node) => {
      const rectangle = node.getBoundingClientRect();
      image = {
        width: rectangle.width,
        height: rectangle.height,
        text: node.textContent,
        inBody: node.parentElement === element.ownerDocument.body,
      };
    };
    element.dispatchEvent(
      new DragEvent("dragstart", {
        bubbles: true,
        dataTransfer,
        clientX: bounds.left + 10,
        clientY: column.getBoundingClientRect().top + 5,
      }),
    );
    element.dispatchEvent(new DragEvent("dragend", { bubbles: true, dataTransfer }));
    return {
      image,
      isClipped: bounds.top < column.getBoundingClientRect().top,
      width: bounds.width,
      height: bounds.height,
      text: element.textContent,
    };
  });
  expect(captured.isClipped).toBe(true);
  expect(captured.image).toEqual({
    width: captured.width,
    height: captured.height,
    text: captured.text,
    inBody: true,
  });
});

// A virtualized board must keep the original destination even as cards move under the pointer.
test("ticket cards make room before release and return on cancellation", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/ui/examples/gallery/recipes/kanban.canvas.tsx#ColumnScrolling",
    "Overflowing cards",
  );
  const cards = preview.getByTestId("renderer-card");
  const first = cards.first();
  const second = cards.nth(1);
  const third = cards.nth(2);
  await expect(third).toBeVisible();
  const before = (await second.boundingBox())!;
  const transfer = await first.evaluateHandle(() => new DataTransfer());
  await first.dispatchEvent("dragstart", { dataTransfer: transfer });
  await third.dispatchEvent("dragover", { dataTransfer: transfer });
  await expect.poll(async () => (await second.boundingBox())!.y).toBeLessThan(before.y - before.height / 2);
  await first.dispatchEvent("dragend", { dataTransfer: transfer });
  await expect.poll(async () => (await second.boundingBox())!.y).toBeCloseTo(before.y, 0);
});
