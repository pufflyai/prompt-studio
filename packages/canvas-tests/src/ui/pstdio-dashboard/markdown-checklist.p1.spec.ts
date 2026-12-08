import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

const example =
  "packages/pstdio-dashboard/src/workbench/canvases/react/renderers/file/shared-text-editors.canvas.tsx#LifecycleAndRecovery";

// Critical: editable checklists must reflect a click immediately and keep Space from changing task state.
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

test("pressing Space on a focused checklist item keeps it checked", async ({ page }) => {
  const preview = await openCanvasPreview(page, example);
  const item = preview.getByRole("checkbox", { name: "Review the next step" });
  const box = (await item.boundingBox())!;
  await page.mouse.click(box.x + 4, box.y + 5);
  await expect(item).toHaveAttribute("aria-checked", "true");
  await expect(item).toBeFocused();
  await item.dispatchEvent("keydown", { key: " ", code: "Space", bubbles: true, cancelable: true });
  await expect(item).toHaveAttribute("aria-checked", "true");
  await item.dispatchEvent("keydown", { key: "Enter", code: "Enter", bubbles: true, cancelable: true });
  await expect(item).toHaveAttribute("aria-checked", "false");
});
