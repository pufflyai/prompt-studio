import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

// Selection must keep keyboard navigation available while the previous lower read is pending.
test("inspect lane titles while switching the board filter", async ({ page }) => {
  const view = await openCanvasPreview(
    page,
    "packages/pstdio-workbench/src/react/renderers/kanban/compact-lane.canvas.tsx#InlineRows",
  );
  const button = (name: string) => view.getByRole("button", { name, exact: true });
  const alpha = button("Alpha");
  const bravo = button("Bravo");
  await expect(alpha).toHaveAttribute("aria-pressed", "false");
  await expect(view.getByRole("region", { name: "Board lane" }).getByText("Todo", { exact: true })).toHaveCount(0);
  await button("Display settings").click();
  await button("Swimlanes Extension lane").click();
  await view.getByRole("menuitem", { name: "None", exact: true }).click();
  await expect(alpha).toHaveCount(0);
  await button("Swimlanes None").click();
  await view.getByRole("menuitem", { name: "Extension lane", exact: true }).click();
  await button("Display settings").click();
  await expect(alpha).toBeVisible();
  await button("Todo only").click();
  await expect(button("Bravo child")).toHaveCount(0);
  await expect(bravo).toBeVisible();
  await button("Clear filters").click();
  await button("Invalidate titles").click();
  await view.getByRole("region", { name: "Board lane" }).press("End");
  await expect(button("Charlie")).toBeVisible();
  await expect(button("Lane-only card")).toHaveCount(0);
  await expect(
    view.getByTestId("lane-column-No status").getByRole("button", { name: "Delta", exact: true }),
  ).toBeVisible();
  await expect(view.getByTestId("board-column-No status").getByTestId("renderer-card")).toHaveCount(0);
  await alpha.press("Enter");
  await expect(alpha).toBeFocused();
  await bravo.press("Space");
  await expect(bravo).toHaveAttribute("aria-pressed", "true");
  await button("Finish Alpha").click();
  await expect(button("Bravo child")).toBeVisible();
  await expect(button("Alpha child")).toHaveCount(0);
  await button("Details for Alpha").press("Enter");
  await expect(button("Details for Alpha")).toHaveAttribute("aria-expanded", "true");
  await expect(view.getByText("Linked tickets · 1")).toBeVisible();
  await button("High priority").click();
  await button("Clear Bravo filter").press("Enter");
  await expect(button("Bravo child")).toBeVisible();
  await expect(button("Alpha child")).toHaveCount(0);
  const column = view.getByTestId("board-column-active");
  const alignment = await column.evaluate((element) => {
    const viewport = element.closest<HTMLElement>('[data-part="viewport"]')!;
    viewport.scrollLeft = 160;
    const lane = viewport.querySelector<HTMLElement>('[data-testid="lane-column-active"]')!;
    return {
      scroll: viewport.scrollLeft,
      error: Math.abs(lane.getBoundingClientRect().x - element.getBoundingClientRect().x),
    };
  });
  expect(alignment.scroll).toBeGreaterThan(0);
  expect(alignment.error).toBeLessThan(2);
  await bravo.press("Enter");
  await button("Close board").click();
  await button("Open board").click();
  await expect(bravo).toHaveAttribute("aria-pressed", "false");
  await expect(button("Details for Alpha")).toHaveAttribute("aria-expanded", "false");
  await button("Clear filters").click();
  await bravo.press("Enter");
  await expect(button("Bravo child")).toBeVisible();
  await button("Move Bravo").click();
  await expect(bravo).toHaveCount(0);
  await expect(button("Clear Bravo filter")).toBeVisible();
  await expect(button("Charlie child")).toBeVisible();
  await expect(button("Bravo child")).toHaveCount(0);
  await view.getByRole("region", { name: "Board lane" }).press("End");
  await expect(bravo).toHaveAttribute("aria-pressed", "true");
  await button("Remove Bravo").click();
  await expect(button("Clear Bravo filter")).toHaveCount(0);
  await expect(bravo).toHaveCount(0);
});

test("clears a deleted row on a paged lane without disclosure", async ({ page }) => {
  const view = await openCanvasPreview(
    page,
    "packages/pstdio-workbench/src/react/renderers/kanban/compact-lane.canvas.tsx#WithoutDisclosure",
  );
  const button = (name: string) => view.getByRole("button", { name, exact: true });
  await button("More resources").click();
  await button("Bravo").click();
  await expect(button("Clear Bravo filter")).toBeVisible();
  await button("Remove Bravo").click();
  await expect(button("Clear Bravo filter")).toHaveCount(0);
  await expect(button("Alpha child")).toBeVisible();
  await button("Restore Bravo").click();
  await button("Bravo").click();
  await expect(button("Clear Bravo filter")).toBeVisible();
  await button("Move Bravo").click();
  await expect(button("Charlie child")).toBeVisible();
  await expect(button("Bravo child")).toHaveCount(0);
  await expect(button("Clear Bravo filter")).toBeVisible();
});
