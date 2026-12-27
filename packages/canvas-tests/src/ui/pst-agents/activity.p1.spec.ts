import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

// A wrapped schedule can put cancellation outside the panel. Collapsing must keep replies reachable.
test("narrow Supervisor Activity keeps schedule controls, hidden messages and multiline composers usable", async ({
  page,
}) => {
  const frame = await openCanvasPreview(
    page,
    "extensions/pst-agents/src/ui/supervisor.canvas.tsx#Activity",
    undefined,
    380,
  );
  const schedule = frame.getByLabel("Upcoming actions", { exact: true });
  await expect(schedule.getByRole("button")).toHaveCount(4);
  const rows = await schedule.locator(".chakra-timeline__item").evaluateAll((items) =>
    items.map((item) => {
      const title = item.querySelector<HTMLElement>("span[title]")!;
      const rect = (selector: string) => item.querySelector(selector)!.getBoundingClientRect();
      const button = rect("button");
      return {
        height: item.getBoundingClientRect().height,
        buttonHeight: button.height,
        right: button.right,
        width: window.innerWidth,
        truncated: title.scrollWidth > title.clientWidth && getComputedStyle(title).textOverflow === "ellipsis",
        indicator: rect(".chakra-timeline__indicator").top,
        end: rect(".chakra-timeline__separator").bottom,
      };
    }),
  );
  expect(rows.filter((row) => row.truncated).length).toBeGreaterThanOrEqual(2);
  expect(rows.some((row) => !row.truncated)).toBe(true);
  for (const [index, row] of rows.entries()) {
    expect(row.height).toBe(row.buttonHeight);
    expect(row.right).toBeLessThanOrEqual(row.width);
    expect(row.right).toBeCloseTo(rows[0].right);
    if (index) expect(row.indicator).toBeCloseTo(rows[index - 1].end);
  }
  const messages = frame.locator('[data-activity-item="first"]');
  await expect(messages).toHaveCount(2);
  await frame.getByRole("button", { name: "See all messages…" }).click();
  await expect(messages).toHaveCount(6);
  const attach = frame.getByRole("button", { name: "Attach file" });
  const send = frame.locator('button[type="submit"]');
  const bottom = (element: Element) => element.getBoundingClientRect().bottom;
  const inputs = frame.locator('[contenteditable="true"]');
  await expect(inputs).toHaveCount(3);
  for (const index of [1, 2]) {
    const editor = inputs.nth(index);
    const height = await editor.evaluate((e) => e.clientHeight);
    await editor.fill("First line");
    await editor.press("Shift+Enter");
    await editor.pressSequentially("Second line");
    await expect.poll(() => editor.evaluate((e) => e.clientHeight)).toBeGreaterThan(height);
    expect(await attach.nth(index).evaluate(bottom)).toBeCloseTo(await send.nth(index).evaluate(bottom));
  }
});
