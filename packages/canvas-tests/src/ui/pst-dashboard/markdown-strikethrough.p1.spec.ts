import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

const example =
  "packages/pstdio-workbench/src/react/renderers/file/native-markdown-file-editor.canvas.tsx#SelectionToolbarWithStrikethrough";

test("the selection toolbar toggles strikethrough in saved Markdown", async ({ page }) => {
  const preview = await openCanvasPreview(page, example);
  const paragraph = preview.getByText("Start with the next step.", { exact: true });
  await paragraph.click();
  await page.keyboard.press("ControlOrMeta+a");
  const strike = preview.getByRole("button", { name: "Strikethrough" });
  const source = preview.getByLabel("Markdown source");
  await strike.click();
  await expect(source).toContainText("~~Start with the next step.~~");
  await expect(strike).toHaveAttribute("aria-pressed", "true");
  await strike.click();
  await expect(source).toHaveText("# Build together Start with the next step.");
  await expect(strike).toHaveAttribute("aria-pressed", "false");
});
