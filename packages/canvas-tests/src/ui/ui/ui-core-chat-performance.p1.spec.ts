import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

test("long conversations keep mounted messages bounded while reading and sending", async ({ page }) => {
  const frame = await openCanvasPreview(page, "packages/ui-core/examples/gallery/recipes/chat.canvas.tsx#Chat");
  const controls = page.frameLocator("[data-verification-host]").getByRole("complementary", { name: "Frame editor" });
  await controls.getByRole("checkbox", { name: "Long conversation" }).press("Space");
  const messages = frame.getByLabel("Conversation messages");
  await expect(messages.getByText("Done. The handoff", { exact: false })).toBeInViewport();
  const rows = messages.locator("ol > li");
  expect(await rows.count()).toBeLessThan(40);
  const outline = frame.getByRole("listbox", { name: "Conversation outline" });
  await expect(outline).toBeVisible();
  const bound = await outline.evaluate((node) => Math.ceil(node.clientHeight / 4) + 8);
  await expect.poll(() => outline.getByRole("option").count()).toBeLessThanOrEqual(bound);
  await messages.evaluate((element) => {
    element.scrollTop = 0;
  });
  await expect(messages.getByText("Check build 1", { exact: true })).toBeInViewport();
  const composer = frame.getByRole("textbox", { name: "Message", exact: true });
  await composer.fill("Review the latest build");
  await composer.press("Enter");
  await expect(messages.getByText("Review the latest build", { exact: true })).toBeInViewport();
  await messages.evaluate((element) => {
    element.scrollTop = 0;
  });
  await expect(messages.getByText("Check build 1", { exact: true })).toBeInViewport();
  await expect(frame.getByRole("button", { name: "Send", exact: true })).toBeVisible();
  await expect(messages.getByText("Check build 1", { exact: true })).toBeInViewport();
  await messages.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  await expect(messages.getByText("Preview response", { exact: true })).toBeInViewport();
  expect(await rows.count()).toBeLessThan(40);
});
