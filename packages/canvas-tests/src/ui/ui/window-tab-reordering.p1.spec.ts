import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

// Critical: active-only close controls must not prevent dragging a project in either direction.
test("reorders project tabs by pointer with only the active tab showing a close control", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/ui/examples/gallery/gallery/navigation.canvas.tsx#WindowTabs",
    "Pointer reordering",
  );
  const tabs = preview.getByRole("tablist", { name: "Project tabs" }).getByRole("tab");
  const active = preview.getByRole("tab", { name: "Docs", exact: true });
  await expect(preview.getByRole("button", { name: /^Close / })).toHaveCount(1);
  // A released tab glides into place. Measure once it rests.
  const settled = () =>
    expect
      .poll(() =>
        active.evaluate((tab) => tab.ownerDocument.getAnimations().filter((a) => a.playState === "running").length),
      )
      .toBe(0);
  const dragTo = async (name: string, fraction = 0.5) => {
    await settled();
    const from = (await active.boundingBox())!;
    const to = (await preview.getByRole("tab", { name, exact: true }).boundingBox())!;
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x + to.width * fraction, to.y + to.height / 2, { steps: 12 });
    await expect.poll(async () => Math.abs((await active.boundingBox())!.x - from.x)).toBeGreaterThan(5);
    if (fraction === 0.5)
      await expect
        .poll(async () => Math.abs((await preview.getByRole("tab", { name, exact: true }).boundingBox())!.x - to.x))
        .toBeGreaterThan(5);
    await page.mouse.up();
  };
  await dragTo("Agentic design");
  await expect(tabs).toHaveText(["Agentic kanban", "Agentic design", "Docs"]);
  await dragTo("Agentic kanban");
  await expect(tabs).toHaveText(["Docs", "Agentic kanban", "Agentic design"]);
  await expect(active).toHaveAttribute("aria-selected", "true");
  // Explicit insertion edges still win over the directional center-drop fallback.
  await dragTo("Agentic design", 0.2);
  await expect(tabs).toHaveText(["Agentic kanban", "Docs", "Agentic design"]);
  // The tab stops at the end of the strip, however far the pointer goes.
  await settled();
  const from = (await active.boundingBox())!;
  const strip = (await preview.getByRole("tablist", { name: "Project tabs" }).boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(strip.x + strip.width + 40, from.y + from.height * 3, { steps: 12 });
  await expect.poll(async () => (await active.boundingBox())!.y).toBeCloseTo(from.y, 0);
  await page.mouse.up();
  await expect(tabs).toHaveText(["Agentic kanban", "Agentic design", "Docs"]);
  // Held by its left edge, the tab reaches the end before the pointer passes the middle of the last one.
  await settled();
  await active.click();
  const first = preview.getByRole("tab", { name: "Agentic kanban", exact: true });
  const start = (await first.boundingBox())!;
  const last = (await active.boundingBox())!;
  await page.mouse.move(start.x + 4, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(last.x + last.width * 0.3, start.y + start.height / 2, { steps: 12 });
  await page.mouse.move(last.x + last.width * 0.8, start.y + start.height / 2, { steps: 4 });
  await expect.poll(async () => last.x - (await active.boundingBox())!.x).toBeGreaterThan(5);
  await page.mouse.up();
  await expect(tabs).toHaveText(["Agentic design", "Docs", "Agentic kanban"]);
});
