import { expect, type Locator, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

/** The most that neighboring items overlap in any painted frame while the list settles, leaving out the dropped one. */
const overlapWhileSettling = (list: Locator, items: string, axis: "x" | "y", release: () => Promise<void>) => {
  const recording = list.evaluate(
    async (root, { items, axis }) => {
      let worst = 0;
      const start = performance.now();
      while (performance.now() - start < 700) {
        // Observers run after animations and layout, so this reads what the frame paints.
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => {
            const observer = new ResizeObserver(() => {
              observer.disconnect();
              resolve();
            });
            observer.observe(root);
          }),
        );
        const boxes = [...root.querySelectorAll<HTMLElement>(items)]
          .filter((item) => {
            for (let node: Element | null = item; node && node !== root; node = node.parentElement) {
              const { opacity, zIndex } = getComputedStyle(node);
              if (Number(opacity) < 0.35 || Number(zIndex) > 0) return false;
            }
            return true;
          })
          .map((item) => item.getBoundingClientRect())
          .map((box) => (axis === "y" ? [box.top, box.bottom] : [box.left, box.right]))
          .sort((left, right) => left[0]! - right[0]!);
        for (let index = 1; index < boxes.length; index++)
          worst = Math.max(worst, boxes[index - 1]![1]! - boxes[index]![0]!);
      }
      return Math.round(worst);
    },
    { items, axis },
  );
  return Promise.all([recording, release()]).then(([worst]) => worst);
};

test("navigation groups of different heights never cover each other on release", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/ui/examples/gallery/gallery/tree-list.canvas.tsx#VirtualSortable",
    "Reorder sections",
  );
  const list = preview.locator("[data-tree-list-virtual]");
  const header = (name: string) => list.locator(`[data-tree-list-focus-id="header:${name}"]`);
  const drag = async (name: string, over: Locator) => {
    const from = (await header(name).boundingBox())!;
    const to = (await over.boundingBox())!;
    await page.mouse.move(from.x + 40, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + 40, to.y + to.height / 2, { steps: 12 });
  };
  const rows = "[data-tree-list-focus-id], [data-tree-list-row=section-empty] p";
  const order = () => list.locator("[data-tree-list-row=section-header]").allTextContents();

  // The pointer rests on a row deep inside the tall group, which drops the small one behind it.
  await drag("Files", list.getByText("Session 6", { exact: true }));
  expect(await overlapWhileSettling(list, rows, "y", () => page.mouse.up())).toBeLessThanOrEqual(1);
  await expect.poll(order).toEqual(["Sessions", "Files", "Drafts", "Tools"]);

  // The tall group folds while it is lifted, and its rows come back on Escape.
  await drag("Sessions", header("Files"));
  expect(
    await overlapWhileSettling(list, rows, "y", async () => {
      await page.keyboard.press("Escape");
      await page.mouse.up();
    }),
  ).toBeLessThanOrEqual(1);
  await expect.poll(order).toEqual(["Sessions", "Files", "Drafts", "Tools"]);
});

test("status widgets make room for one held at the end of the bar", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/pstdio-workbench/src/react/header/content-header.canvas.tsx#ReorderableItems",
    undefined,
    1120,
  );
  const bar = preview.locator("[data-status-bar-items]");
  const widget = bar.locator('[data-status-bar-item="iframe-widget"]');
  const last = bar.locator('[data-status-bar-item="Performance"]');
  const start = (await widget.boundingBox())!;
  const end = (await last.boundingBox())!;
  await page.mouse.move(start.x + 3, start.y + start.height / 2);
  await page.mouse.down();
  // The widget stops at the end of the bar before the pointer passes the middle of the last widget.
  await page.mouse.move(end.x + end.width * 0.25, start.y, { steps: 12 });
  await page.mouse.move(end.x + end.width * 0.75, start.y, { steps: 4 });
  await expect
    .poll(async () => {
      const box = (await last.boundingBox())!;
      return box.x + box.width - (await widget.boundingBox())!.x;
    })
    .toBeLessThanOrEqual(1);
  expect(await overlapWhileSettling(bar, "[data-status-bar-item]", "x", () => page.mouse.up())).toBeLessThanOrEqual(1);
  await expect(widget).toHaveAttribute("data-status-bar-slot", "trailing");

  // Held in the empty space left of the group, it lands on that side of the group.
  const holdAt = async (x: number) => {
    const held = (await widget.boundingBox())!;
    await page.mouse.move(held.x + 3, held.y + held.height / 2);
    await page.mouse.down();
    await page.mouse.move(x, held.y + held.height / 2, { steps: 12 });
    await page.mouse.up();
    // A released widget glides into place. Measure once it rests.
    await page.waitForTimeout(300);
  };
  const box = (await bar.boundingBox())!;
  await holdAt(box.x + box.width / 2);
  await expect(widget).toHaveAttribute("data-status-bar-slot", "center");
  const group = (await bar.locator('[data-status-bar-item="Connection"]').boundingBox())!;
  await holdAt(group.x - 30);
  await expect(widget).toHaveAttribute("data-status-bar-slot", "trailing");
  const right = (await widget.boundingBox())!;
  expect(right.x + right.width).toBeLessThan(
    (await bar.locator('[data-status-bar-item="Connection"]').boundingBox())!.x,
  );
});

test("a dragged tool stays on its action bar", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/pstdio-workbench/src/react/renderers/controls/controls-view.canvas.tsx#ToolsAndDocumentMenu",
  );
  const toolbar = preview.getByRole("toolbar", { name: "Tools" });
  const tool = toolbar.locator('[data-action-bar-item="move"]');
  const start = (await tool.boundingBox())!;
  const range = () => toolbar.evaluate((node) => node.closest("[data-part=viewport]")!.scrollHeight);
  const resting = await range();
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(start.x + start.width / 2, start.y + 2000, { steps: 12 });
  await expect(tool).toHaveAttribute("data-dragging", "true");
  // Auto-scroll would chase a tool that extends the bar it is dragged along.
  await page.waitForTimeout(300);
  expect(await range()).toBe(resting);
  await page.mouse.up();
  await expect
    .poll(() => toolbar.locator("[data-action-bar-item]").evaluateAll((nodes) => nodes.at(-1)!.dataset.actionBarItem))
    .toBe("move");
});
