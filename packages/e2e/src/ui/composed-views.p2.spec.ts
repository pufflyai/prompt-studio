import { expect, type Locator, test } from "@playwright/test";
import { createFixtureProject } from "./helpers/fixture-project";

let project: Awaited<ReturnType<typeof createFixtureProject>> | undefined;

test.afterEach(async () => {
  const owned = project;
  project = undefined;
  await owned?.remove();
});

// Risk: a composed view loses a control, or a popover opens without its title and actions.
test("a composed view shows its toolbar, page button, panel, resource action and popover header", async ({
  page,
  request,
}, testInfo) => {
  project = await createFixtureProject(page, request, "composed-views");
  const ran = (command: string) =>
    page.waitForResponse((response) =>
      new URL(response.url()).pathname.endsWith(`/e2e.composed-views.command.${command}/execute`),
    );
  await page.goto(`${project.extensionPath}/parcels`);
  const row = page.getByText("Blue parcel", { exact: true });
  await expect(row).toBeVisible();
  const added = ran("add");
  await page.getByRole("button", { name: "Add parcel", exact: true }).click();
  expect((await added).ok()).toBe(true);
  // Buttons beside the board belong with the page's buttons, although the view declares them after the board.
  const track = page.getByRole("button", { name: "Track parcels", exact: true });
  const routes = page.getByRole("button", { name: /Routes/ });
  const top = async (item: Locator) => (await item.boundingBox())?.y ?? Number.POSITIVE_INFINITY;
  expect(Math.max(await top(track), await top(routes))).toBeLessThan(await top(row));
  const tracked = ran("track");
  await track.click();
  expect((await tracked).ok()).toBe(true);
  await routes.click();
  await expect(page.getByText("North route", { exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("page.png") });

  await row.click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: "Unstamp parcel" })).toHaveCount(0);
  const stamped = ran("stamp");
  await page.getByRole("menuitem", { name: "Stamp parcel" }).click();
  expect((await (await stamped).json()).outcome).toMatchObject({ status: "success", value: "one" });

  await page.getByRole("button", { name: "Parcels today" }).click();
  const popover = page.getByRole("dialog", { name: "Recent parcels" });
  await expect(popover.getByRole("heading", { name: "Recent parcels" })).toBeVisible();
  await expect(popover.getByText("Red parcel", { exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("popover.png") });
  const sent = ran("add");
  await popover.getByRole("button", { name: "Send a parcel", exact: true }).click();
  expect((await sent).ok()).toBe(true);
});
