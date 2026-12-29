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
  await expect(schedule.getByRole("button")).toHaveCount(5);
  const rows = await schedule.locator(".chakra-timeline__item").evaluateAll((items) =>
    items.map((item) => {
      const title = item.querySelector<HTMLElement>("span[title]")!;
      const start = title.firstElementChild as HTMLElement;
      const end = title.lastElementChild as HTMLElement;
      const rect = (selector: string) => item.querySelector(selector)!.getBoundingClientRect();
      const button = rect("button");
      return {
        height: item.getBoundingClientRect().height,
        buttonHeight: button.height,
        right: button.right,
        width: window.innerWidth,
        truncated: start.scrollWidth > start.clientWidth && getComputedStyle(start).textOverflow === "ellipsis",
        name: title.title,
        fullText: title.textContent,
        visibleEnd:
          end.scrollWidth <= end.clientWidth &&
          end.getBoundingClientRect().right <= title.getBoundingClientRect().right &&
          end.textContent,
        indicator: rect(".chakra-timeline__indicator").top,
        end: rect(".chakra-timeline__separator").bottom,
      };
    }),
  );
  expect(rows.filter((row) => row.truncated).length).toBeGreaterThanOrEqual(2);
  expect(rows.some((row) => !row.truncated)).toBe(true);
  for (const [index, row] of rows.entries()) {
    expect(row.fullText).toContain(row.name);
    if (row.truncated) expect(row.visibleEnd).toBe(row.name.slice(-5));
    expect(row.height).toBe(row.buttonHeight);
    expect(row.right).toBeLessThanOrEqual(row.width);
    expect(row.right).toBeCloseTo(rows[0].right);
    if (index) expect(row.indicator).toBeCloseTo(rows[index - 1].end);
  }
  const messages = frame.locator('[data-activity-item="first"]');
  const thread = frame.locator('article[data-activity-item="first"]');
  const expand = thread.getByRole("button", { name: "Show 4 additional messages" });
  const collapse = thread.getByRole("button", { name: "Collapse messages" });
  await expect(messages).toHaveCount(2);
  await expect(collapse).toHaveCount(0);
  await expect(expand.locator("svg")).toBeVisible();
  expect(
    await expand.evaluate(
      (button) => button.getBoundingClientRect().width === button.parentElement!.getBoundingClientRect().width,
    ),
  ).toBe(true);
  await expand.press("Enter");
  await expect(collapse).toBeFocused();
  await expect(messages).toHaveCount(6);
  await expect(expand).toHaveCount(0);
  const sessions = thread.getByRole("button", { name: "Open in Sessions" });
  await expect(collapse.locator("svg")).toBeVisible();
  const collapseBox = await collapse.boundingBox();
  const sessionsBox = await sessions.boundingBox();
  expect(collapseBox!.y).toBeCloseTo(sessionsBox!.y);
  expect(collapseBox!.x + collapseBox!.width).toBeLessThanOrEqual(sessionsBox!.x);
  await collapse.press("Space");
  await expect(expand).toBeFocused();
  await expect(messages).toHaveCount(2);
  await expect(collapse).toHaveCount(0);
  await expect(expand).toBeVisible();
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
