import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

const canvas = "extensions/pst-agents/src/ui/activity-send.canvas.tsx#SlowDelivery";

test("sent messages show at once, in order and only once, while the field stays usable", async ({ page }) => {
  const preview = await openCanvasPreview(page, canvas);
  const composer = preview.getByRole("textbox", { name: /Message Supervisor/ });
  const prompts = preview.locator('[data-activity-part="prompt"]');
  await expect(prompts).toHaveCount(1);

  await composer.click();
  await page.keyboard.type("Check the docs");
  await page.keyboard.press("Enter");
  // The host takes 1.5 seconds to accept each message.
  await expect(prompts).toHaveCount(2, { timeout: 500 });
  await expect(prompts.last()).toContainText("Check the docs");
  await expect(preview.getByRole("status").filter({ hasText: "Starting" })).toBeVisible();
  await expect(composer).toHaveText("");

  await page.keyboard.type("Then the changelog");
  await page.keyboard.press("Enter");
  await expect(prompts).toHaveCount(3, { timeout: 500 });

  // Count on every frame: the saved message must replace the pending one, never join it.
  const most = await prompts.first().evaluate(async (element) => {
    const { document } = element.ownerDocument.defaultView!;
    let count = 0;
    const end = performance.now() + 5000;
    while (performance.now() < end) {
      count = Math.max(count, document.querySelectorAll('[data-activity-part="prompt"]').length);
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
    return count;
  });
  expect(most).toBe(3);
  await expect(prompts.nth(1)).toContainText("Check the docs");
  await expect(prompts.nth(2)).toContainText("Then the changelog");
  await expect(preview.getByRole("status").filter({ hasText: "Starting" })).toHaveCount(0);
});

test("a reply that cannot be sent stays in its thread while the reader keeps typing, and can be retried", async ({
  page,
}) => {
  const preview = await openCanvasPreview(page, canvas);
  const reply = preview.getByRole("textbox", { name: /Leave a reply/ });
  const prompts = preview.locator('[data-activity-part="prompt"]');
  const problems = preview.getByRole("alert").filter({ hasText: "Not sent. Supervisor is offline." });
  await reply.click();
  await page.keyboard.type("First fail");
  await page.keyboard.press("Enter");
  // The field takes focus back once it has cleared.
  await expect(reply).toHaveText("");
  await expect(reply).toBeFocused();
  await page.keyboard.type("Second fail");
  await page.keyboard.press("Enter");
  await expect(prompts).toHaveCount(3, { timeout: 500 });
  await expect(reply).toHaveText("");
  await expect(reply).toBeFocused();
  // The failures arrive while this is typed.
  const text = "I am still writing the next message while both of those fail to send";
  await page.keyboard.type(text, { delay: 60 });
  await expect(problems).toHaveCount(2);
  await expect(reply).toBeFocused();
  await expect(reply).toHaveText(text);
  await expect(prompts.nth(1)).toContainText("First fail");
  await expect(prompts.nth(2)).toContainText("Second fail");

  // The host accepts a retry only with the original request key.
  await preview.getByRole("button", { name: "Retry" }).first().click();
  await expect(problems).toHaveCount(1);
  await expect(preview.getByText("Supervisor is typing")).toBeVisible();
  await expect(prompts).toHaveCount(3);

  await preview.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(prompts).toHaveCount(2);
  await expect(reply).toBeFocused();
  await expect(reply).toContainText("Second fail");
  await expect(reply).toContainText(text);
});

test("the same message sent twice arrives twice, each retried on its own", async ({ page }) => {
  const preview = await openCanvasPreview(page, canvas);
  const composer = preview.getByRole("textbox", { name: /Message Supervisor/ });
  const problems = preview.getByRole("alert").filter({ hasText: "Not sent. Supervisor is offline." });
  await composer.click();
  for (let count = 0; count < 2; count++) {
    await expect(composer).toHaveText("");
    await expect(composer).toBeFocused();
    await page.keyboard.type("Same fail");
    await page.keyboard.press("Enter");
  }
  await expect(problems).toHaveCount(2);

  await preview.getByRole("button", { name: "Retry" }).last().click();
  await expect(preview.getByText("Supervisor is typing")).toHaveCount(1);
  await expect(problems).toHaveCount(1);
  await preview.getByRole("button", { name: "Retry" }).click();
  await expect(preview.getByText("Supervisor is typing")).toHaveCount(2);
  await expect(problems).toHaveCount(0);
  await expect(preview.locator('[data-activity-part="prompt"]')).toHaveCount(3);
});

test("a refused message can be sent again as a new request", async ({ page }) => {
  const preview = await openCanvasPreview(page, canvas);
  await preview.getByRole("textbox", { name: /Message Supervisor/ }).click();
  await page.keyboard.type("Please refuse this");
  await page.keyboard.press("Enter");
  const problem = preview.getByRole("alert").filter({ hasText: "Not sent. The model is not set up." });
  await expect(problem).toBeVisible();
  await preview.getByRole("button", { name: "Retry" }).click();
  await expect(preview.getByText("Supervisor is typing")).toBeVisible();
  await expect(problem).toHaveCount(0);
});

test("a message that finishes sending leaves the reader where they scrolled", async ({ page }) => {
  const preview = await openCanvasPreview(page, canvas);
  const composer = preview.getByRole("textbox", { name: /Message Supervisor/ });
  await composer.click();
  for (const name of ["One", "Two", "Three"]) {
    await expect(composer).toHaveText("");
    await expect(composer).toBeFocused();
    await page.keyboard.insertText(`${name}. ${"This message is long enough to fill the list. ".repeat(30)}`);
    await page.keyboard.press("Enter");
  }
  const list = preview.getByLabel("Activity", { exact: true });
  await expect.poll(() => list.evaluate((node) => node.scrollTop)).toBeGreaterThan(200);
  await list.evaluate((node) => node.scrollTo({ top: 0 }));
  // All three messages finish sending within six seconds.
  await expect(preview.getByText("Supervisor is typing")).toHaveCount(3, { timeout: 8000 });
  expect(await list.evaluate((node) => node.scrollTop)).toBe(0);
});

test("a message that may have arrived can only be sent again as it is", async ({ page }) => {
  const preview = await openCanvasPreview(page, canvas);
  const prompts = preview.locator('[data-activity-part="prompt"]');
  await preview.getByRole("textbox", { name: /Message Supervisor/ }).click();
  await page.keyboard.type("Please lose the answer");
  await page.keyboard.press("Enter");
  const problem = preview.getByRole("alert").filter({ hasText: "Not sent. Connection lost." });
  await expect(problem).toBeVisible();
  await expect(preview.getByRole("button", { name: "Edit", exact: true })).toHaveCount(0);
  // The notice for the failed reload has its own Retry.
  await problem.locator("xpath=..").getByRole("button", { name: "Retry" }).click();
  await expect(preview.getByText("Supervisor is typing")).toBeVisible();
  await expect(problem).toHaveCount(0);
  await expect(prompts).toHaveCount(2);
});
