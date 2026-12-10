import { expect, test } from "@playwright/test";

// Critical: essential save/version actions remain reachable in a narrow Canvas view.
test("saved-version actions stay inside the frame editor in a narrow view", async ({ page }) => {
  await page.goto("/?frame=design%2Fshaders%2Fsection-hatch%2Fshader.canvas.tsx%23Preview");
  const shell = page.frameLocator("[data-verification-host]");
  const panel = shell.locator("[data-canvas-item]");
  await expect(panel.locator("iframe")).toHaveAttribute("data-frame-ready", "true");
  await panel.locator("[data-canvas-select]").click();
  const editor = shell.getByRole("complementary", { name: "Frame editor" });
  await expect(editor).toBeVisible();
  await page.setViewportSize({ width: 400, height: 900 });
  for (const name of ["Save as new version", "Delete version"]) {
    const action = editor.getByRole("button", { name, exact: true });
    await action.scrollIntoViewIfNeeded();
    const bounds = (await editor.boundingBox())!;
    const button = (await action.boundingBox())!;
    expect(button.x + button.width).toBeLessThanOrEqual(bounds.x + bounds.width);
  }
});
