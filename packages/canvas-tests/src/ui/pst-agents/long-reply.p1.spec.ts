import { expect, type FrameLocator, type Page, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

const canvas = "extensions/pst-agents/src/ui/supervisor.canvas.tsx";

const message = (preview: Page | FrameLocator, id: string) => preview.locator(`[data-activity-item="${id}"]`);

test("a long reply expands and collapses in place without moving the reader", async ({ page }) => {
  const preview = await openCanvasPreview(page, `${canvas}#LongReply`);
  const ending = preview.getByText("All 24 can merge today.");
  const more = preview.getByRole("button", { name: "Show full message" });
  await expect(more).toHaveCount(1);
  await expect(ending).toHaveCount(0);
  // The button spans the card, like the one that shows more messages.
  const card = (await preview.locator('article[data-activity-item="long"]').boundingBox())!;
  expect(card.width - (await more.boundingBox())!.width).toBeLessThan(4);

  const start = preview.getByText("I checked every open pull request.");
  // Focusing the button scrolls it into view. Only the expansion itself must leave the reader in place.
  await more.focus();
  const before = await start.boundingBox();
  await more.press("Enter");
  await expect(ending).toBeAttached();
  const after = await start.boundingBox();
  expect(Math.abs(after!.y - before!.y)).toBeLessThan(2);

  const less = preview.getByRole("button", { name: "Show less" });
  await expect(less).toBeFocused();
  await less.scrollIntoViewIfNeeded();
  await less.press("Enter");
  await expect(ending).toHaveCount(0);
  await expect(more).toBeFocused();
  await expect(more).toBeInViewport();
});

test("a reply that cannot load keeps its start and offers another try", async ({ page }) => {
  const preview = await openCanvasPreview(page, `${canvas}#LongReplyUnavailable`);
  await preview.getByRole("button", { name: "Show full message" }).click();
  await expect(preview.getByRole("alert")).toHaveText("Could not load the full message. Try again.");
  await expect(preview.getByText("I checked every open pull request.")).toBeVisible();
  await expect(preview.getByRole("button", { name: "Show full message" })).toBeEnabled();
});

test("an expanded message stays open when its session gets a new turn", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "extensions/pst-agents/src/ui/activity-refresh.canvas.tsx#NewTurnWhileExpanded",
  );
  await message(preview, "report").getByRole("button", { name: "Show full message" }).click();
  const ending = preview.getByText("The report ends here.");
  await expect(ending).toBeVisible();
  // The host reads the reply again for a second. The message must stay on screen in every frame.
  const add = preview.getByRole("button", { name: "Add a turn" });
  const missing = await add.evaluate(async (button) => {
    (button as HTMLButtonElement).click();
    const end = performance.now() + 2000;
    let frames = 0;
    while (performance.now() < end) {
      if (!document.body.textContent?.includes("The report ends here.")) frames++;
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
    return frames;
  });
  expect(missing).toBe(0);
});

test("an expanded message keeps its place when later messages collapse the thread", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "extensions/pst-agents/src/ui/activity-refresh.canvas.tsx#NewTurnWhileExpanded",
  );
  await message(preview, "report").getByRole("button", { name: "Show full message" }).click();
  await expect(preview.getByText("The report ends here.")).toBeVisible();
  await preview.getByRole("button", { name: "Add two replies" }).click();
  await expect(preview.getByRole("button", { name: "Show 3 additional messages" })).toBeVisible();
  await expect(preview.getByText("The report ends here.")).toBeVisible();
});

test("a finished wake without a reply says so instead of offering another try", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "extensions/pst-agents/src/ui/activity-refresh.canvas.tsx#NewTurnWhileExpanded",
  );
  const wake = message(preview, "tools");
  await wake.getByRole("button", { name: "Show reply" }).click();
  await expect(wake.getByText("This run ended without a reply.")).toBeVisible();
  await expect(wake.getByRole("button", { name: "Show reply" })).toHaveCount(0);
});

test("a wake reply opened early stays open when its saved answer arrives", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "extensions/pst-agents/src/ui/activity-refresh.canvas.tsx#NewTurnWhileExpanded",
  );
  await message(preview, "wake").getByRole("button", { name: "Show reply" }).click();
  await expect(preview.getByText("No step was slow.")).toBeVisible();
  await preview.getByRole("button", { name: "Finish the runs" }).click();
  await expect(preview.getByText("The release is ready.")).toBeVisible();
  await expect(preview.getByText("No step was slow.")).toBeVisible();
});

test("a message expanded during its run shows the rest once the run ends", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "extensions/pst-agents/src/ui/activity-refresh.canvas.tsx#NewTurnWhileExpanded",
  );
  await message(preview, "live").getByRole("button", { name: "Show full message" }).click();
  await expect(preview.getByText("Then the notes.")).toBeVisible();
  await expect(preview.getByText("Then the version.")).toHaveCount(0);
  await preview.getByRole("button", { name: "Finish the runs" }).click();
  await expect(preview.getByText("Then the version.")).toBeVisible();
});

test("Show full message on an opening message stays clear of the linked resources below it", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "extensions/pst-agents/src/ui/activity-refresh.canvas.tsx#NewTurnWhileExpanded",
  );
  const thread = message(preview, "notes");
  const links = thread.getByRole("group", { name: "Linked resources" });
  await expect(links).toBeVisible();
  const clearOfLinks = async (name: string) => {
    const [button, group] = await Promise.all([
      thread.getByRole("button", { name }).boundingBox(),
      links.boundingBox(),
    ]);
    expect(button!.y + button!.height).toBeLessThanOrEqual(group!.y);
  };
  await clearOfLinks("Show full message");
  await thread.getByRole("button", { name: "Show full message" }).click();
  await expect(preview.getByText("Then I will share them.")).toBeVisible();
  await clearOfLinks("Show less");
});
