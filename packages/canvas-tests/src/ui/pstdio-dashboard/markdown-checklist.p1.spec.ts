import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

const example =
  "packages/pstdio-workbench/src/react/renderers/file/shared-text-editors.canvas.tsx#LifecycleAndRecovery";

// Critical: editable checklists must reflect a click immediately, and Enter or Space must edit text, never toggle a task.
test("a checklist click updates the focused editor and shared Markdown", async ({ page }) => {
  const preview = await openCanvasPreview(page, example);
  const item = preview.getByRole("checkbox", { name: "Review the next step" });
  await item.getByText("Review the next step", { exact: true }).click();
  const box = (await item.boundingBox())!;
  await page.mouse.click(box.x + 4, box.y + 5);
  expect(await item.getAttribute("aria-checked")).toBe("true");
  await expect(preview.getByRole("textbox", { name: "Installed editor source" })).toHaveValue(
    /- \[x\] Review the next step/,
  );
});

test("checking a task keeps typing in its text; Enter adds a task and ControlOrMeta+Enter toggles it", async ({
  page,
}) => {
  const preview = await openCanvasPreview(page, example);
  const item = preview.getByRole("checkbox", { name: "Review the next step" });
  const tasks = preview.getByRole("checkbox");
  const count = await tasks.count();
  await item.getByText("Review the next step", { exact: true }).click();
  const box = (await item.boundingBox())!;
  await page.mouse.click(box.x + 4, box.y + 5);
  await expect(item).toHaveAttribute("aria-checked", "true");
  await expect(item).not.toBeFocused();
  await page.keyboard.press("End");
  await page.keyboard.press("Space");
  await page.keyboard.press("Enter");
  await expect(item).toHaveAttribute("aria-checked", "true");
  expect((await item.textContent())?.replace(/\u00a0/g, " ")).toBe("Review the next step ");
  await expect(tasks).toHaveCount(count + 1);
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(item).toHaveAttribute("aria-checked", "false");
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowLeft");
  await expect(item).not.toBeFocused();
});

test("Enter after clicking the empty end of a task line adds a task below without toggling it", async ({ page }) => {
  const preview = await openCanvasPreview(page, example);
  const item = preview.getByRole("checkbox", { name: "Review the next step" });
  const tasks = preview.getByRole("checkbox");
  const count = await tasks.count();
  const checked = await item.getAttribute("aria-checked");
  const box = (await item.boundingBox())!;
  await page.mouse.click(box.x + box.width - 10, box.y + box.height / 2);
  await page.keyboard.press("Enter");
  await expect(tasks).toHaveCount(count + 1);
  await expect(item).toHaveAttribute("aria-checked", checked!);
  await expect(tasks.nth((await tasks.allTextContents()).indexOf("Review the next step") + 1)).toHaveText("");
});
