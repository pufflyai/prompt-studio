import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

// Critical keyboard behavior: Space accepts a suggestion only in an empty input and otherwise stays a space.
test("Space fills in the suggested reply without sending it or losing ordinary spaces", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/ui/examples/gallery/recipes/chat-composer.canvas.tsx#SuggestedReply",
  );
  const suggested = preview.getByRole("group", { name: "Suggested reply", exact: true });
  const input = suggested.locator('[contenteditable="true"]');

  await input.click();
  await input.press("Space");
  await expect(input).toHaveText("Yes, open the pull request.");
  await input.pressSequentially(" Thanks a lot");
  await expect(input).toHaveText("Yes, open the pull request. Thanks a lot");

  const typed = preview
    .getByRole("group", { name: "Long suggestion", exact: true })
    .locator('[contenteditable="true"]');
  await typed.click();
  await typed.pressSequentially("No, wait");
  await expect(typed).toHaveText("No, wait");

  const working = preview.getByRole("group", { name: "While the agent works", exact: true });
  await expect(working.getByText("Yes, open the pull request.")).toHaveCount(0);
});
