import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

// Critical: badge pointer and keyboard activation must not open or drag its ticket.
for (const example of ["Ticket resources", "List resources"]) {
  test(`${example}: linked badges open their resource without activating or dragging the ticket`, async ({ page }) => {
    const frame = await openCanvasPreview(
      page,
      "packages/ui/examples/gallery/recipes/kanban.canvas.tsx#CollectionBadgeList",
      example,
      // List properties collapse into a menu when all the badges occupy more than half the row.
      example === "List resources" ? 1800 : undefined,
    );
    const workspace = frame.getByRole("button", { name: "Working copy" });
    await workspace.click();
    await expect(frame.getByRole("status")).toHaveText("Opened: Workspace; Drags: 0");
    const artifact = frame.getByRole("button", { name: "Prototype" });
    await artifact.focus();
    await artifact.press("Enter");
    await expect(frame.getByRole("status")).toHaveText("Opened: Artifact; Drags: 0");
    await workspace.focus();
    await workspace.press("Space");
    await expect(frame.getByRole("status")).toHaveText("Opened: Workspace; Drags: 0");
    const box = (await workspace.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 80, box.y + box.height / 2 + 40, { steps: 10 });
    await page.mouse.up();
    await expect(frame.getByRole("status")).toHaveText("Opened: Workspace; Drags: 0");
    await frame.getByText("Saved resource", { exact: true }).click();
    await expect(frame.getByRole("status")).toHaveText("Opened: Workspace; Drags: 0");
    await frame.getByText("Open related work", { exact: true }).click();
    await expect(frame.getByRole("status")).toHaveText("Opened: Ticket; Drags: 0");
  });
}

test.describe("narrow list on touch screens", () => {
  test.use({ hasTouch: true });

  test("holding row properties leaves the ticket context menu closed", async ({ page }) => {
    const frame = await openCanvasPreview(
      page,
      "packages/ui/examples/gallery/recipes/kanban.canvas.tsx#CollectionBadgeList",
      "List resources",
    );
    await frame.getByRole("button", { name: "Narrow list" }).click();
    const more = frame.getByRole("button", { name: "Show row properties" });
    const archive = frame.getByRole("menuitem", { name: "Archive", exact: true });
    const cdp = await page.context().newCDPSession(page);
    await page.clock.install();
    const box = (await more.boundingBox())!;
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) }],
    });
    try {
      await page.clock.runFor(1_000);
      await expect(archive).toBeHidden();
    } finally {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    }
  });
});
