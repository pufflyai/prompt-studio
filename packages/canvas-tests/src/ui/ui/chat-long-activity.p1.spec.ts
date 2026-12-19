import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

test.use({ viewport: { width: 1200, height: 1100 } });

// Critical regression: a single tool-heavy turn must not mount hundreds of hidden editors.
test("long activity stays virtualized within one reply", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/ui/examples/gallery/recipes/chat-panel.canvas.tsx#LongActivity",
    "Long activity",
  );
  const log = preview.getByRole("log");
  const viewport = log.locator(':scope > [data-scope="scroll-area"] > [data-part="viewport"]');
  const answer = log.getByText("The review is complete.", { exact: true });
  const first = log.getByText(/^Reasoning step 1\./);
  const prompt = log
    .locator('[data-chat-message-list-item="user"]')
    .getByText("Review the workspace.", { exact: true });
  const editors = log.locator("[data-lexical-editor]");
  const tools = log.getByText(/^ls src\/step-\d+$/);
  const lastTool = log.getByText("ls src/step-200", { exact: true });
  const lastToolOutput = log.getByText("Found module 200", { exact: true });
  const reply = log.locator('[data-chat-message-id="answer"]');

  const checkTranscript = async () => {
    await expect(answer).toBeInViewport();
    await expect.poll(() => editors.count()).toBeLessThan(30);
    await expect.poll(() => tools.count()).toBeLessThan(30);
    await expect(first).toHaveCount(0);
    await lastTool.click();
    await expect(lastToolOutput).toBeInViewport();

    await viewport.press("Home");
    await expect(prompt).toBeInViewport();
    await expect(first).toBeInViewport();
    await expect(log.getByText(/ls src\/step-1$/)).toBeInViewport();
    await expect(answer).toHaveCount(0);
    await expect(lastToolOutput).toHaveCount(0);
    await expect.poll(() => editors.count()).toBeLessThan(30);
    await expect.poll(() => tools.count()).toBeLessThan(30);

    await log.getByRole("button", { name: "Scroll to latest message" }).click();
    await expect(answer).toBeInViewport();
    await expect(lastToolOutput).toBeInViewport();
    await expect(reply.getByRole("button", { name: "Copy message" })).toHaveCount(1);
  };

  await checkTranscript();
  await preview.getByRole("button", { name: "Replay one message" }).click();
  await checkTranscript();
});

// Clicking message text leaves focus on the page, where the browser's animated Home used to stop short of the start.
test("Home after clicking reply text reaches the start of a long reply", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/ui/examples/gallery/recipes/chat-panel.canvas.tsx#LongActivity",
    "Long activity",
  );
  const log = preview.getByRole("log");
  const answer = log.getByText("The review is complete.", { exact: true });
  await expect(answer).toBeInViewport();
  await answer.click();
  await page.keyboard.press("Home");
  await expect(log.getByText(/^Reasoning step 1\./)).toBeInViewport();
  await expect(answer).toHaveCount(0);
});

// A final-position assertion misses a blank frame while older rows are first measured.
test("older activity stays visible and moves in scroll order on its first and second pass", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/ui/examples/gallery/recipes/chat-panel.canvas.tsx#LongActivity",
    "Long activity",
  );
  const log = preview.getByRole("log");
  const viewport = log.locator(':scope > [data-scope="scroll-area"] > [data-part="viewport"]');
  const answer = log.getByText("The review is complete.", { exact: true });

  for (const pass of ["first", "second"]) {
    await expect(answer).toBeInViewport();
    await expect
      .poll(() => viewport.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop))
      .toBeLessThan(2);
    await viewport.hover();
    const sampling = await viewport.evaluateHandle((el) => {
      const indices: (number | null)[] = [];
      let frame = 0;
      const sample = () => {
        const { left, top, width, height } = el.getBoundingClientRect();
        const node = el.ownerDocument.elementFromPoint(left + width / 2, top + height / 2);
        const row = node?.closest<HTMLElement>("[data-chat-row-key]");
        indices.push(row ? Number(row.dataset.index) : null);
        frame = requestAnimationFrame(sample);
      };
      sample();
      return () => {
        cancelAnimationFrame(frame);
        return indices;
      };
    });
    for (let step = 0; step < 4; step++) {
      const scrolled = await viewport.evaluateHandle((el) => ({
        end: new Promise<void>((done) => el.addEventListener("scrollend", () => done(), { once: true })),
      }));
      await page.mouse.wheel(0, -510);
      await scrolled.evaluate(async ({ end }) => {
        await end;
        await new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
      });
      await scrolled.dispose();
    }
    const indices = await sampling.evaluate((stop) => stop());
    await sampling.dispose();
    expect(indices, pass).not.toContain(null);
    const visited = indices.filter((index) => index !== null);
    expect(visited.at(-1), pass).toBeLessThan(visited[0]);
    expect(visited, pass).toEqual([...visited].sort((a, b) => b - a));
    if (pass === "first") await log.getByRole("button", { name: "Scroll to latest message" }).click();
  }
});

test("repeated saved message ids keep replies in separate rows when scrolling", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/ui/examples/gallery/recipes/chat-panel.canvas.tsx#LongActivity",
    "Repeated message history",
  );
  const log = preview.getByRole("log");
  const viewport = log.locator(':scope > [data-scope="scroll-area"] > [data-part="viewport"]');
  const replies = log.locator('[data-chat-message-list-item="response"]');
  const first = log.getByText(/^Reasoning step 1\./);
  const finalTable = log.getByRole("table").filter({ hasText: "Workspace" });

  const checkRows = async () => {
    await expect(finalTable).toBeInViewport();
    await expect
      .poll(() =>
        replies.evaluateAll((elements) => {
          const rows = elements.map((element) => ({
            index: Number((element as HTMLElement).dataset.index),
            rect: element.getBoundingClientRect(),
          }));
          return rows.slice(1).flatMap(({ index, rect }, position) => {
            const previous = rows[position];
            return index <= previous.index || rect.top < previous.rect.bottom - 1 ? [[previous.index, index]] : [];
          });
        }),
      )
      .toEqual([]);
  };

  await checkRows();
  await viewport.press("Home");
  await expect(first).toBeInViewport();
  await log.getByRole("button", { name: "Scroll to latest message" }).click();
  await checkRows();
});

// A clipped reasoning block or table can hide part of a reply in a narrow conversation.
test("read both ends of a long reasoning block and the last column of a wide reply", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/ui/examples/gallery/recipes/chat-panel.canvas.tsx#LongActivity",
    "Narrow conversation",
  );
  const log = preview.getByRole("log");
  const viewport = log.locator(':scope > [data-scope="scroll-area"] > [data-part="viewport"]');
  const first = log.getByText(/^Checking module 1\./);
  const last = log.getByText(/^Checking module 40\./);
  const table = log.getByRole("table");
  const result = table.getByText("Approved", { exact: true });

  // The scaled Canvas iframe reports 0.9999997 for a fully visible cell. Allow subpixel rounding.
  const fullyVisible = { ratio: 0.99999 };
  await expect(last).toBeInViewport(fullyVisible);
  await expect(first).not.toBeInViewport();
  await viewport.press("Home");
  await expect(first).toBeInViewport(fullyVisible);
  await expect(last).not.toBeInViewport();
  await viewport.press("End");
  await expect(last).toBeInViewport(fullyVisible);
  const start = table.getByText("Dashboard", { exact: true });
  await expect(start).toBeInViewport(fullyVisible);
  await expect(result).not.toBeInViewport();
  await start.hover();
  await page.mouse.wheel(1500, 0);
  await expect(result).toBeInViewport(fullyVisible);
  await expect(last).toBeInViewport(fullyVisible);
});
