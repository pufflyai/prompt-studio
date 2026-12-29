import { expect, type Locator, test } from "@playwright/test";
import { createFixtureProject } from "./helpers/fixture-project";

let project: Awaited<ReturnType<typeof createFixtureProject>> | undefined;

test.beforeEach(async ({ page, request }) => {
  project = await createFixtureProject(page, request, "page-sections");
});

test.afterEach(async () => {
  const owned = project;
  project = undefined;
  await owned?.remove();
});

/** The controls of the page and of the open section share the row of tabs. */
const expectInRow = async (tab: Locator, actions: Locator[]) => {
  const [row, ...boxes] = await Promise.all([tab, ...actions].map((item) => item.boundingBox()));
  for (const box of boxes) {
    expect(box!.x).toBeGreaterThan(row!.x + row!.width);
    expect(Math.abs(box!.y + box!.height / 2 - row!.y - row!.height / 2)).toBeLessThan(4);
  }
};

// Risk: a link opens the wrong section, a section offers another one's actions, or switching loses what was typed.
test("a page opens the section in its URL and keeps each section as people left it", async ({ page }) => {
  const depot = `${project!.extensionPath}/depot`;
  const parcels = page.getByRole("tab", { name: "Parcels", exact: true });
  const routes = page.getByRole("tab", { name: "Routes", exact: true });
  const plan = page.getByRole("button", { name: "Plan route", exact: true });
  const refresh = page.getByRole("button", { name: "Refresh depot", exact: true });
  const openSection = () => new URL(page.url()).searchParams.get("tab");

  await page.goto(depot);
  await expect(parcels).toHaveAttribute("aria-selected", "true");
  await expect(page.getByText("Blue parcel", { exact: true })).toBeVisible();
  await expect(refresh).toBeVisible();
  await expect(plan).toHaveCount(0);
  expect(openSection()).toBeNull();
  await expectInRow(routes, [
    page.getByRole("button", { name: "Search this view" }),
    page.getByRole("button", { name: "Count 2 parcels", exact: true }),
    refresh,
  ]);

  await page.getByRole("button", { name: "Search this view" }).click();
  const search = page.getByRole("textbox", { name: "Search this view" });
  await search.fill("blue");
  await expect(page.getByText("Red parcel", { exact: true })).toHaveCount(0);

  await routes.click();
  await expect(page.getByText("North route", { exact: true })).toBeVisible();
  await expect.poll(openSection).toBe("routes");
  await expect(refresh).toBeVisible();
  await expectInRow(routes, [plan, refresh]);
  const planned = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith("/e2e.page-sections.command.plan/execute"),
  );
  await plan.click();
  expect((await planned).ok()).toBe(true);

  await parcels.click();
  await expect.poll(openSection).toBeNull();
  await expect(search).toHaveValue("blue");
  await expect(page.getByText("Blue parcel", { exact: true })).toBeVisible();
  await expect(page.getByText("Red parcel", { exact: true })).toHaveCount(0);
  await expect(plan).toHaveCount(0);

  await routes.click();
  await expect.poll(openSection).toBe("routes");
  await page.reload();
  await expect(routes).toHaveAttribute("aria-selected", "true");
  await expect(page.getByText("North route", { exact: true })).toBeVisible();
  expect(openSection()).toBe("routes");

  await page.goto(`${depot}?tab=missing`);
  await expect(parcels).toHaveAttribute("aria-selected", "true");
  await expect(page.getByText("Blue parcel", { exact: true })).toBeVisible();
});
