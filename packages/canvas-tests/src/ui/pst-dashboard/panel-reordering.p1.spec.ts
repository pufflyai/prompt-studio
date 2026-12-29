import { expect, type Locator, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

const bounds = async (locator: Locator) => (await locator.boundingBox())!;

// Critical: people arrange Navigation, Main and Side freely, and moving them must not reload live views.
test("panels are carried into any horizontal order with their live content", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/pstdio-workbench/src/react/region/whole-panel-placement.canvas.tsx#EmbeddedNavigation",
  );
  const side = preview.locator('[data-workbench-panel="side"]:visible');
  const main = preview.locator('[data-workbench-panel="main"]');
  const navigation = preview.locator('[data-workbench-region="sidenav"]');
  const header = preview.locator('[data-workbench-panel-drag="side"]');
  const embedded = preview.frameLocator('iframe[title="Navigation view"]').locator("body");
  const draft = side.getByRole("textbox", { name: "Retained draft" });
  await draft.fill("Keep this draft");
  await embedded.evaluate((body) => body.setAttribute("data-kept", ""));
  const order = async () => {
    const columns = await Promise.all(
      Object.entries({ navigation, main, side }).map(async ([name, column]) => ({ name, x: (await bounds(column)).x })),
    );
    return columns.sort((a, b) => a.x - b.x).map(({ name }) => name);
  };
  const lift = async (travel: number) => {
    const box = await bounds(header);
    // Free header space between Add panel and the float button.
    const x = box.x + box.width * 0.9;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + travel, y + 4, { steps: 12 });
  };
  expect(await order()).toEqual(["navigation", "main", "side"]);
  const start = { main: await bounds(main), side: await bounds(side) };
  const gap = start.side.x - start.main.x - start.main.width;

  // The panel stays under the pointer and Main makes room. Nothing changes size.
  const pastMain = -(start.main.width * 0.7);
  await lift(pastMain);
  expect((await bounds(side)).x).toBeCloseTo(start.side.x + pastMain, 0);
  await expect.poll(async () => (await bounds(main)).x - start.main.x).toBeGreaterThan(start.side.width - 1);
  expect((await bounds(side)).width).toBeCloseTo(start.side.width, 0);
  expect((await bounds(main)).width).toBeCloseTo(start.main.width, 0);
  // Anything the app adds to the page during the drag leaves the panel under the pointer.
  await header.evaluate((element) => element.ownerDocument.body.append(element.ownerDocument.createElement("div")));
  const grip = await bounds(header);
  await page.mouse.move(grip.x + grip.width * 0.9 + 20, grip.y + grip.height / 2, { steps: 4 });
  await expect.poll(async () => (await bounds(side)).x).toBeCloseTo(start.side.x + pastMain + 20, 0);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect.poll(async () => (await bounds(side)).x).toBeCloseTo(start.side.x, 0);
  expect(await order()).toEqual(["navigation", "main", "side"]);

  await lift(pastMain);
  await page.mouse.up();
  await expect.poll(async () => (await bounds(side)).x).toBeCloseTo(start.main.x, 0);
  expect(await order()).toEqual(["navigation", "side", "main"]);

  // Side goes beyond Navigation, so Navigation now sits between the two.
  await lift(-(await bounds(navigation)).width);
  await page.mouse.up();
  await expect.poll(order).toEqual(["side", "navigation", "main"]);
  await expect.poll(async () => (await bounds(main)).x).toBeCloseTo(start.main.x + start.side.width + gap, 0);
  await expect(draft).toHaveValue("Keep this draft");
  await expect(embedded).toHaveAttribute("data-kept", "");

  await header.focus();
  await header.press("Shift+F10");
  await preview.getByRole("menuitem", { name: "Move panel to the right", exact: true }).click();
  await expect.poll(order).toEqual(["navigation", "side", "main"]);
  await expect(draft).toHaveValue("Keep this draft");
  await expect(embedded).toHaveAttribute("data-kept", "");
});

// Critical: a press inside a panel's content must not move the panel.
test("Navigation moves by its top and passes Main after a short drag", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "packages/pstdio-workbench/src/react/region/whole-panel-placement.canvas.tsx#Interactive",
  );
  const navigation = preview.locator('[data-workbench-panel-drag="sidenav"]');
  const main = preview.locator('[data-workbench-panel="main"]');
  const start = await bounds(navigation);
  const scale = start.width / (await navigation.evaluate((element) => element.getBoundingClientRect().width));
  const drag = async (top: number) => {
    const x = start.x + start.width / 2;
    const y = start.y + top * scale;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 100 * scale, y, { steps: 8 });
  };

  await drag(200);
  await expect(navigation).not.toHaveAttribute("data-panel-dragging");
  await page.mouse.up();
  expect((await bounds(navigation)).x).toBeCloseTo(start.x, 0);

  await drag(12);
  await expect(navigation).toHaveAttribute("data-panel-dragging", "true");
  await page.mouse.up();
  await expect.poll(async () => (await bounds(navigation)).x > (await bounds(main)).x).toBe(true);
});
