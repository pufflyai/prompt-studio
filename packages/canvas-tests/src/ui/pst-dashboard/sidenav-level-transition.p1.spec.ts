import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

test("the sidebar slides on entry and return and stays still with reduced motion", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/pstdio-workbench/src/react/workbench/main-navigation.canvas.tsx#SidenavLevelTransition",
  );
  const enter = preview.getByRole("button", { name: "Open pages" });
  const back = preview.getByRole("button", { name: "Back" });
  // Capture short animations in the frame even if the runner pauses between actions.
  const body = preview.locator("body");
  await body.evaluate((element) => {
    element.addEventListener("animationstart", (event) => {
      const row = event.target as HTMLElement;
      if (row.dataset.navDirection) element.dataset.slide = row.dataset.navDirection;
    });
  });
  await enter.click();
  await expect(body).toHaveAttribute("data-slide", "enter");
  await back.click();
  await expect(body).toHaveAttribute("data-slide", "leave");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await enter.click();
  await expect(back).toBeVisible();
  await expect(preview.locator("[data-nav-direction]")).toHaveCount(0);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect(body).toHaveAttribute("data-slide", "leave");
});
