import { expect, type Page, test } from "@playwright/test";
import { createFixtureProject } from "./helpers/fixture-project";

let project: Awaited<ReturnType<typeof createFixtureProject>> | undefined;

test.beforeEach(async ({ page, request }) => {
  project = await createFixtureProject(page, request, "side-parcels");
  await page.goto(`${project.extensionPath}/depot`);
  await expect(page.getByText("Gate open", { exact: true })).toBeVisible();
});

test.afterEach(async () => {
  const owned = project;
  project = undefined;
  await owned?.remove();
});

const openLink = (page: Page, id: string) => page.locator(`[id='e2e.side-parcels.navigation-item.${id}']`).click();

// Risk: changing pages or reloading closes the item people opened beside them or its section, or it cannot become a page.
test("an item in Side keeps its section across pages and opens as a page when dropped on Main", async ({ page }) => {
  await openLink(page, "side");
  const tab = page.locator('[data-workbench-panel-header="side"]').getByRole("tab", { name: "Blue parcel" });
  const history = page.getByRole("tab", { name: "History", exact: true });
  await expect(tab).toBeVisible();
  await history.click();
  await expect(page.getByText("Packed in Zurich", { exact: true })).toBeVisible();

  await openLink(page, "red");
  await expect(tab).toBeVisible();
  await openLink(page, "depot");
  await expect(page.getByText("Gate open", { exact: true })).toBeVisible();
  await expect(tab).toBeVisible();
  await page.reload();
  await expect(tab).toBeVisible();
  await expect(history).toHaveAttribute("aria-selected", "true");

  const from = (await tab.boundingBox())!;
  const main = (await page.locator('[data-workbench-panel="main"]').first().boundingBox())!;
  const [x, y] = [from.x + from.width / 2, from.y + from.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 20, y + 10, { steps: 5 });
  await page.mouse.move(main.x + main.width / 2, main.y + main.height / 2, { steps: 15 });
  await page.mouse.up();
  await expect.poll(() => new URL(page.url()).pathname).toContain("/parcel");
  await expect(tab).toHaveCount(0);
  await expect(page.getByText("Packed in Zurich", { exact: true })).toBeVisible();
  expect(new URL(page.url()).searchParams.get("tab")).toBe("history");

  await page.locator("[data-view-location]").click();
  await page.getByRole("menuitem", { name: "Move to Side", exact: true }).click();
  await expect(tab).toBeVisible();
  await expect(history).toHaveAttribute("aria-selected", "true");
});

// Risk: only people who can drag a tab can open it as a page.
test("the menu of a tab in Side opens it as a page", async ({ page }) => {
  await openLink(page, "side");
  const tab = page.locator('[data-workbench-panel-header="side"]').getByRole("tab", { name: "Blue parcel" });
  await tab.focus();
  await page.keyboard.press("Shift+F10");
  await page.getByRole("menuitem", { name: "Move to Main", exact: true }).click();
  await expect.poll(() => new URL(page.url()).pathname).toContain("/parcel");
  await expect(tab).toHaveCount(0);
  await expect(page.getByText("Two kilograms", { exact: true })).toBeVisible();
});

// Risk: a panel and a section with the same id share their data, so one of them never loads.
test("a section and a panel with the same id each show their own content", async ({ page }) => {
  await openLink(page, "red");
  await expect(page.getByText("Packed in Zurich", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Labels", exact: true }).click();
  await expect(page.getByText("Fragile label", { exact: true })).toBeVisible();
  // Both load at the same time now.
  await page.reload();
  await expect(page.getByText("Fragile label", { exact: true })).toBeVisible();
  await expect(page.getByText("Packed in Zurich", { exact: true })).toBeVisible();
});

// Risk: a link to one item loads that section for every item that people opened before.
test("a page kept in the background does not load the section of the open one", async ({ page }) => {
  await openLink(page, "blue");
  await expect(page.getByText("Two kilograms", { exact: true })).toBeVisible();
  await openLink(page, "red");
  await expect(page.getByText("Packed in Zurich", { exact: true })).toBeVisible();
  const selected = page.locator('[data-view-tabs="e2e.side-parcels.view.detail"] [role="tab"][aria-selected="true"]');
  await expect(selected).toHaveText(["Details", "History"]);
});

// Risk: a page that reuses its view loads every section again for each item.
test("a page that reuses its view keeps its loaded sections for the next item", async ({ page }) => {
  await openLink(page, "track-blue");
  await expect(page.getByText("Packed in Zurich", { exact: true })).toBeVisible();
  await openLink(page, "track-red");
  await expect(page.getByText("Two kilograms", { exact: true })).toBeVisible();
  await expect(page.locator('[data-view-tabs="e2e.side-parcels.view.track"]')).toHaveCount(1);
  await expect(
    page.getByRole("tabpanel", { includeHidden: true }).getByRole("table", { includeHidden: true }),
  ).toHaveCount(1);
});
