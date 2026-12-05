import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

const recipes = "packages/ui-core/examples/gallery/recipes";
test("workweek shows booked time and switches the clock without changing the schedule", async ({ page }) => {
  const frame = await openCanvasPreview(page, `${recipes}/calendar.canvas.tsx#Calendar`);
  const calendar = frame.getByRole("region", { name: "Schedule calendar" });
  await expect(calendar.locator("[data-calendar-date]")).toHaveCount(5);
  await expect(calendar.locator(".pstdio-calendar-summary")).toHaveText("Week.11hours booked");
  await expect(calendar.getByRole("radio", { name: "24h" })).toBeChecked();
  const review = calendar.locator('[data-calendar-card="design"] time');
  await expect(review).toHaveText("10:00–11:30");
  await calendar.getByRole("radio", { name: "12h" }).click();
  await expect(review).toHaveText(/10:00.*AM.*11:30.*AM/i);
  await calendar.getByRole("button", { name: "Month", exact: true }).click();
  await expect(calendar.getByRole("grid")).toBeVisible();
  await calendar.getByRole("button", { name: "Week", exact: true }).click();
  await expect(review).toHaveText(/10:00.*AM.*11:30.*AM/i);
});

test("narrow workweeks keep readable columns and scroll to Friday", async ({ page }) => {
  const frame = await openCanvasPreview(page, `${recipes}/calendar.canvas.tsx#Calendar`);
  await frame.owner().evaluate((element) => element.style.setProperty("width", "390px", "important"));
  const viewport = frame.locator('.pstdio-week-scroll [data-slot="scroll-area-viewport"]');
  await expect.poll(() => viewport.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
  await viewport.evaluate((element) => {
    element.scrollLeft = element.scrollWidth;
  });
  await expect.poll(() => viewport.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
  await expect(frame.getByRole("button", { name: /^Retrospective,/ })).toBeInViewport();
});

for (const recipe of [
  { frame: "calendar.canvas.tsx#Calendar", name: "Week schedule", accent: '[data-calendar-card="focus"]' },
  { frame: "calendar.canvas.tsx#Month", name: "Month planning", accent: '[data-calendar-card="focus"]' },
  { frame: "timeline.canvas.tsx#Timeline", name: "Timeline", accent: '[data-kind="video"] .pstdio-media-clip' },
]) {
  test(`${recipe.name} follows the selected frame theme`, async ({ page }) => {
    const frame = await openCanvasPreview(page, `${recipes}/${recipe.frame}`);
    const shell = page.frameLocator("[data-verification-host]");
    const surface = frame.locator(".pstdio-schedule-poster");
    const accent = frame.locator(recipe.accent).first();
    const background = () => surface.evaluate((element) => getComputedStyle(element).backgroundColor);
    const light = await background();
    await shell.getByRole("button", { name: `Theme for ${recipe.name}`, exact: true }).click();
    await shell.getByRole("menuitem", { name: "Prompt Contrast Dark", exact: true }).click();
    await expect.poll(background).not.toBe(light);
    const expected = await surface.evaluate((element) => {
      const probe = element.ownerDocument.createElement("i");
      probe.style.cssText = "background:var(--ui-primary);color:var(--ui-primary-foreground)";
      element.append(probe);
      const style = getComputedStyle(probe);
      const colors = [style.backgroundColor, style.color];
      probe.remove();
      return colors;
    });
    await expect(accent).toHaveCSS("background-color", expected[0]);
    await expect(accent).toHaveCSS("color", expected[1]);
  });
}
