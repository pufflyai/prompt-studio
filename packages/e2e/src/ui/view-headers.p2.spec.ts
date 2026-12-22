import type { Locator, Page } from "@playwright/test";
import { folderProjectInput } from "../helpers/folder-project";
import { fixtureTest } from "../scripts/fixture-test";
import { expect, test } from "../scripts/playwright-test";
import { uiOrigin } from "../ui-server";

const headers = fixtureTest("panels", test);
const panel = (page: Page, id: string) => page.locator(`[data-workbench-panel="${id}"]:visible`);
const toolbar = (page: Page, id: string) =>
  page.frameLocator(`[data-workbench-header-panel="${id}"] iframe[title="Letter toolbar"]:visible`);
const openToolbar = async (page: Page, id: string) => {
  const position = await panel(page, id)
    .locator("[data-workbench-content-header]")
    .getAttribute("data-menu-header-position");
  if (position === "left" || position === "right")
    await panel(page, id).getByRole("button", { name: "View controls", exact: true }).click();
  await expect(toolbar(page, id).getByRole("textbox", { name: "Letter search" })).toBeVisible();
};
const move = async (page: Page, target: Locator, name: string) => {
  await target.click({ button: "right" });
  await page.getByRole("menuitem", { name, exact: true }).click();
};

const expectShortMenuKeepsHeaderDocked = async (page: Page, menu: Locator, menuBounds: Locator, header: Locator) => {
  await expect(header.getByRole("button", { name: "Close Main left menu", exact: true })).toHaveAttribute(
    "aria-expanded",
    "true",
  );
  const section = menu.getByText("Events", { exact: true });
  const first = menu.getByRole("option", { name: "Event 1", exact: true });
  await expect(first).toBeVisible();
  await section.click();
  await expect(first).toBeHidden();
  await expect.poll(async () => (await menu.boundingBox())!.height).toBeLessThan(200);
  expect((await menu.boundingBox())!.height).toBeLessThanOrEqual((await menuBounds.boundingBox())!.height);
  await section.click();
  await expect(first).toBeVisible();

  const bounds = (await menu.boundingBox())!;
  // Pointer events from a portaled menu must not dock its owner's header.
  await page.mouse.move(bounds.x + 20, bounds.y + bounds.height / 2);
  await page.mouse.down();
  await page.mouse.move(bounds.x + 40, bounds.y + bounds.height / 2 + 8, { steps: 5 });
  await expect(page.locator("[data-menu-header-drop]")).toHaveCount(0);
  await page.mouse.up();
  await expect(header).toHaveAttribute("data-menu-header-position", "right");
};

headers("keeps a public header view and menus with their live tab across destinations", async ({ page, request }) => {
  // Critical risk: hidden controls, wrong resource commands, or iframe reloads after moving a view.
  const created = await request.post(`${uiOrigin}/v1/projects`, { data: folderProjectInput({ name: "View headers" }) });
  expect(created.ok()).toBe(true);
  const { id } = await created.json();
  await page.addInitScript(() => localStorage.setItem("onboarding-complete", "true"));
  await page.setViewportSize({ width: 1600, height: 1000 });
  try {
    await page.goto(`/projects/${id}/extensions/test.panel-views/mailbox`);
    await expect(toolbar(page, "main").getByLabel("Header for landing", { exact: true })).toBeVisible();
    await expect(panel(page, "main").locator('[data-workbench-content-header="main"]:visible')).toHaveCount(0);
    await expect(
      panel(page, "main")
        .locator('[data-workbench-panel-header="main"]')
        .frameLocator('iframe[title="Letter toolbar"]:visible')
        .getByRole("textbox", { name: "Letter search" }),
    ).toBeVisible();
    await toolbar(page, "main").getByRole("textbox", { name: "Letter search" }).fill("keep this query");
    await panel(page, "main")
      .frameLocator('iframe[title="Letter viewer"]:visible')
      .getByRole("button", { name: "Switch to A", exact: true })
      .click();
    await expect(toolbar(page, "main").getByLabel("Header for A", { exact: true })).toBeVisible();
    await toolbar(page, "main").getByRole("textbox", { name: "Letter search" }).fill("A query");
    const mainMenu = panel(page, "main").frameLocator('iframe[title="Letter browser"]:visible');
    await panel(page, "main").getByRole("button", { name: "Open Main right menu", exact: true }).click();
    await mainMenu.getByRole("textbox", { name: "Letter menu draft" }).fill("menu state follows A");
    await panel(page, "main").getByRole("button", { name: "Close Main right menu", exact: true }).click();
    await move(page, page.locator('[data-workbench-panel-header="main"]'), "Move to Side");
    const side = panel(page, "side");
    const tab = side.getByRole("tab", { name: "Letter A", exact: true });
    await expect(tab).toBeVisible();
    const subheader = side.locator('[data-workbench-content-header="side"]');
    await expect(subheader).toBeVisible();
    await openToolbar(page, "side");
    await expect(toolbar(page, "side").getByRole("textbox", { name: "Letter search" })).toHaveValue("A query");
    await page.locator('[data-workbench-panel-header="main"]').click();
    await openToolbar(page, "side");
    await toolbar(page, "side").getByRole("textbox", { name: "Letter search" }).focus();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await expect(toolbar(page, "side").getByRole("status", { name: "Header context", exact: true })).toHaveText(
      "Command for A",
    );
    await expect(
      side
        .locator('[data-workbench-panel-header="side"]')
        .getByRole("button", { name: /(?:Open|Close) Side right menu/ }),
    ).toHaveCount(0);
    await expect(subheader.getByRole("button", { name: /(?:Open|Close) Side right menu/ })).toBeVisible();

    await side.getByRole("button", { name: "Float Side Panel", exact: true }).click();
    await side.getByRole("button", { name: "Reattach Side Panel", exact: true }).click();
    await subheader.getByRole("button", { name: "Open Side right menu", exact: true }).click();
    await expect(
      page.frameLocator('iframe[title="Letter browser"]:visible').getByRole("textbox", { name: "Letter menu draft" }),
    ).toHaveValue("menu state follows A");
    await page.keyboard.press("Escape");
    await side.getByRole("button", { name: "Add panel", exact: true }).click();
    await expect(page.getByRole("menu", { name: "Add panel", exact: true })).toBeVisible();
    await page.getByRole("menuitem", { name: "New letter viewer", exact: true }).click({ timeout: 15_000 });
    await expect(side.frameLocator('iframe[title="Letter viewer"]:visible').getByText(/^Viewing draft-/)).toBeVisible();
    await side
      .frameLocator('iframe[title="Letter viewer"]:visible')
      .getByRole("button", { name: "Switch to B", exact: true })
      .click();
    await openToolbar(page, "side");
    await expect(toolbar(page, "side").getByLabel("Header for B", { exact: true })).toBeVisible();
    await toolbar(page, "side").getByRole("textbox", { name: "Letter search" }).fill("B query");
    await tab.click();
    await openToolbar(page, "side");
    await expect(toolbar(page, "side").getByRole("textbox", { name: "Letter search" })).toHaveValue("A query");
    await tab.click({ button: "right" });
    await expect(page.getByRole("menuitem", { name: "Move to Secondary" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await openToolbar(page, "side");
    await expect(toolbar(page, "side").getByRole("textbox", { name: "Letter search" })).toHaveValue("A query");
    await expect(panel(page, "side").locator('[data-workbench-content-header="side"]')).toBeVisible();
    const restoredMenu = panel(page, "side")
      .locator('[data-workbench-content-header="side"]')
      .getByRole("button", { name: /(?:Open|Close) Side right menu/ });
    await expect(restoredMenu).toBeVisible();
    await restoredMenu.click();
    await expect(
      page.frameLocator('iframe[title="Letter browser"]:visible').getByRole("textbox", { name: "Letter menu draft" }),
    ).toHaveValue("menu state follows A");
    await page.keyboard.press("Escape");
    await openToolbar(page, "side");
    await toolbar(page, "side").getByRole("button", { name: "Read header context" }).press("Enter");
    await expect(toolbar(page, "side").getByRole("status", { name: "Header context", exact: true })).toHaveText(
      "Command for A",
    );
    await page.keyboard.press("Escape");
    await tab.hover({ timeout: 5000 });
    const returning = (await tab.boundingBox())!;
    const destination = (await panel(page, "main").boundingBox())!;
    await page.mouse.move(returning.x + returning.width / 2, returning.y + returning.height / 2);
    await page.mouse.down();
    await page.mouse.move(returning.x + returning.width / 2 + 10, returning.y + returning.height / 2, { steps: 3 });
    await page.mouse.move(destination.x + destination.width / 2, destination.y + destination.height / 2, { steps: 12 });
    await expect(page.locator('[data-workbench-tab-drop="main"][data-drop-active]')).toBeVisible();
    await page.mouse.up();
    await expect(
      panel(page, "main")
        .locator('[data-workbench-panel-header="main"]')
        .frameLocator('iframe[title="Letter toolbar"]:visible')
        .getByRole("textbox", { name: "Letter search" }),
    ).toHaveValue("A query");
    await expect(panel(page, "main").locator('[data-workbench-content-header="main"]:visible')).toHaveCount(0);
  } finally {
    await request.delete(`${uiOrigin}/v1/projects/${id}`);
  }
});

test("Extensions search remains usable after its page becomes a tab", async ({ page, request }) => {
  const created = await request.post(`${uiOrigin}/v1/projects`, {
    data: folderProjectInput({ name: "Extensions header" }),
  });
  expect(created.ok()).toBe(true);
  const { id } = await created.json();
  try {
    await page.addInitScript(() => localStorage.setItem("onboarding-complete", "true"));
    await page.goto(`/projects/${id}/extensions`);
    const main = panel(page, "main");
    await expect(
      main.locator('[data-workbench-panel-header="main"]').getByRole("textbox", { name: /Search extensions/ }),
    ).toBeVisible();
    const mainSearch = main.getByRole("textbox", { name: /Search extensions/ });
    await mainSearch.fill("Canvas search text");
    await mainSearch.press("Home");
    const input = (await mainSearch.boundingBox())!;
    await page.mouse.move(input.x + 12, input.y + input.height / 2);
    await page.mouse.down();
    await page.mouse.move(input.x + 72, input.y + input.height / 2, { steps: 10 });
    await page.mouse.up();
    await expect
      .poll(() =>
        mainSearch.evaluate((node: HTMLInputElement) =>
          Math.abs((node.selectionEnd ?? 0) - (node.selectionStart ?? 0)),
        ),
      )
      .toBeGreaterThan(0);
    await mainSearch.fill("Canvas");
    await page.getByRole("button", { name: "Enter Main fullscreen", exact: true }).click();
    await expect(main.getByRole("textbox", { name: /Search extensions/ })).toHaveValue("Canvas");
    await page.getByRole("button", { name: "Exit Main fullscreen", exact: true }).click();
    await move(page, main.locator('[data-workbench-panel-header="main"]'), "Move to Side");
    const side = panel(page, "side");
    await expect(side.getByRole("tab", { name: "Extensions", exact: true })).toBeVisible();
    const search = page
      .locator('[data-workbench-header-panel="side"]')
      .getByRole("textbox", { name: /Search extensions/ });
    await expect(search).toHaveValue("Canvas");
    await search.fill("no-such-extension-query");
    await expect(side.getByTestId("extensions-empty")).toBeVisible();
    await page.keyboard.press("Escape");
    await side.getByRole("button", { name: "Clear search", exact: true }).click();
    await expect(search).toHaveValue("");
  } finally {
    await request.delete(`${uiOrigin}/v1/projects/${id}`);
  }
});

headers(
  "docks one menu header, reorders icons and keeps displaced menus closed after resizing",
  async ({ page, request }) => {
    const created = await request.post(`${uiOrigin}/v1/projects`, {
      data: folderProjectInput({ name: "Movable menu header" }),
    });
    expect(created.ok()).toBe(true);
    const { id } = await created.json();
    await page.addInitScript(() => localStorage.setItem("onboarding-complete", "true"));
    await page.setViewportSize({ width: 1600, height: 1000 });
    try {
      await page.goto(`/projects/${id}/extensions/test.panel-views/collection`);
      const main = panel(page, "main");
      const pageHeader = main.locator('[data-workbench-panel-header="main"]');
      const tabTray = main.locator('[data-workbench-tab-tray="main"]');
      await expect(pageHeader.getByRole("navigation", { name: "breadcrumb" })).toBeVisible();
      await expect(pageHeader.getByRole("tab")).toHaveCount(0);
      await expect(tabTray.getByRole("tab", { name: "Letter browser", exact: true })).toBeVisible();
      await expect(main.locator('[data-workbench-content-header="main"]:visible')).toHaveCount(0);
      await main.getByRole("button", { name: "Add panel", exact: true }).click();
      await page.getByRole("menuitem", { name: "New letter viewer", exact: true }).click();
      const header = main.locator('[data-workbench-content-header="main"]');
      await expect(toolbar(page, "main").getByRole("textbox", { name: "Letter search" })).toBeVisible();
      await toolbar(page, "main").getByRole("textbox", { name: "Letter search" }).fill("keep while docking");
      await expect(main.locator("[data-workbench-panel-menu]:visible")).toHaveCount(0);
      await header.getByRole("button", { name: "Open Main right menu", exact: true }).click();
      await header.getByRole("button", { name: "Open Main bottom menu", exact: true }).click();
      await expect(main.locator('[data-workbench-panel-menu="main-right-menu"]')).toBeVisible();
      await expect(main.locator('[data-workbench-panel-menu="main-bottom-menu"]')).toBeVisible();
      await page.setViewportSize({ width: 1600, height: 400 });
      await expect(main.locator('[data-workbench-panel-menu="main-bottom-menu"]')).toBeHidden();
      await expect(page.getByRole("dialog", { name: "Letter activity", exact: true })).toBeHidden();
      await page.setViewportSize({ width: 1600, height: 1000 });
      await expect(main.locator('[data-workbench-panel-menu="main-right-menu"]')).toBeVisible();
      await expect(main.locator('[data-workbench-panel-menu="main-bottom-menu"]')).toBeHidden();
      await header.getByRole("button", { name: "Open Main bottom menu", exact: true }).click();
      await expect(main.locator('[data-workbench-panel-menu="main-bottom-menu"]')).toBeVisible();
      await move(
        page,
        main.getByRole("button", { name: "Close Main right menu", exact: true }),
        "Open Letter browser on the bottom",
      );
      await expect(main.locator('[data-workbench-panel-menu="main-bottom-menu"]')).toBeVisible();
      await main.getByRole("button", { name: "Close Main bottom menu: Letter browser", exact: true }).click();
      await page.setViewportSize({ width: 1600, height: 400 });
      await expect(page.getByRole("dialog", { name: "Letter browser", exact: true })).not.toBeVisible();
      await move(
        page,
        main.getByRole("button", { name: "Open Main bottom menu: Letter browser", exact: true }),
        "Open Letter browser on the right",
      );
      await expect(main.locator('[data-workbench-panel-menu="main-right-menu"]')).toBeVisible();
      await move(
        page,
        main.getByRole("button", { name: "Close Main right menu", exact: true }),
        "Open Letter browser on the bottom",
      );
      await expect(page.getByRole("dialog", { name: "Letter browser", exact: true })).toBeVisible();
      await page.keyboard.press("Escape");
      await move(
        page,
        main.getByRole("button", { name: "Open Main bottom menu: Letter browser", exact: true }),
        "Open Letter browser on the right",
      );
      await expect(main.locator('[data-workbench-panel-menu="main-right-menu"]')).toBeVisible();
      await page.setViewportSize({ width: 1600, height: 1000 });
      await main.getByRole("button", { name: "Open Main bottom menu", exact: true }).click();
      await expect(main.locator('[data-workbench-panel-menu="main-bottom-menu"]')).toBeVisible();
      await expect(main.locator('[data-workbench-panel-menu="main-right-menu"]')).toBeVisible();
      const activity = main.getByRole("button", { name: "Close Main bottom menu", exact: true });
      await move(page, activity, "Open Letter activity on the left");
      await expect(main.locator('[data-workbench-panel-menu="main-left-menu"]')).toBeVisible();
      const iconOrder = () =>
        header
          .locator("[data-action-bar-item]")
          .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-action-bar-item")));
      const beforeDrag = await iconOrder();
      const browserButton = header.getByRole("button", { name: "Close Main right menu", exact: true });
      const activityButton = header.getByRole("button", { name: "Close Main left menu", exact: true });
      const source = (await browserButton.boundingBox())!;
      const target = (await activityButton.boundingBox())!;
      await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
      await page.mouse.down();
      await page.mouse.move(target.x + 2, target.y + target.height / 2, { steps: 10 });
      await page.mouse.up();
      await expect.poll(iconOrder).not.toEqual(beforeDrag);
      await expect(header).toHaveAttribute("data-menu-header-position", "top");
      const dockBounds = (await header.boundingBox())!;
      await page.mouse.move(dockBounds.x + 8, dockBounds.y + dockBounds.height / 2);
      await page.mouse.down();
      await page.mouse.move(dockBounds.x + 24, dockBounds.y + dockBounds.height / 2, { steps: 4 });
      const rightDock = main.locator('[data-menu-header-drop="right"]');
      await expect(rightDock).toBeVisible();
      const dockTarget = (await rightDock.boundingBox())!;
      await page.mouse.move(dockTarget.x + dockTarget.width / 2, dockTarget.y + dockTarget.height / 2, { steps: 10 });
      await page.mouse.up();
      await expect(header).toHaveAttribute("data-menu-header-position", "right");
      await expect(main.locator("[data-workbench-content-header]")).toHaveCount(1);
      const bounds = await header.boundingBox();
      const ownerBounds = await main.boundingBox();
      expect(Math.abs(bounds!.x + bounds!.width - ownerBounds!.x - ownerBounds!.width)).toBeLessThan(2);
      expect(bounds!.width).toBeLessThan(40);
      await openToolbar(page, "main");
      await expect(toolbar(page, "main").getByRole("textbox", { name: "Letter search" })).toHaveValue(
        "keep while docking",
      );
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog", { name: "View controls", exact: true })).toBeHidden();
      await expect(header.getByRole("button", { name: "View controls", exact: true })).toBeFocused();
      const lastIcon = header.getByRole("button", { name: "Close Main right menu", exact: true });
      const beforeOrder = await iconOrder();
      await lastIcon.focus();
      await expect(lastIcon).toBeFocused();
      await page.keyboard.press("Alt+ArrowUp");
      await expect.poll(iconOrder).not.toEqual(beforeOrder);
      const order = await iconOrder();
      await page.setViewportSize({ width: 700, height: 600 });
      await expect(header).toHaveAttribute("aria-label", "Menu header dock");
      await expect(header.getByRole("toolbar", { name: "Menu header", exact: true })).toBeVisible();
      await expect(main.locator('[data-workbench-panel-menu="main-left-menu"]')).not.toBeVisible();
      await move(
        page,
        header.getByRole("button", { name: "Open Main right menu", exact: true }),
        "Open Letter browser on the right",
      );
      await expect(page.getByRole("dialog", { name: "Letter browser", exact: true })).toBeVisible();
      await header.getByRole("button", { name: "Open Main left menu", exact: true }).click();
      await expect(page.getByRole("dialog", { name: "Letter activity", exact: true })).toBeVisible();
      await expect(page.getByRole("dialog", { name: "Letter browser", exact: true })).toBeVisible();
      const menuBounds = main.locator('[data-workbench-menu-bounds="main"]');
      await expect
        .poll(async () => {
          const owner = (await menuBounds.boundingBox())!,
            menu = (await page.getByRole("dialog", { name: "Letter activity", exact: true }).boundingBox())!;
          return Math.abs(owner.x - menu.x);
        })
        .toBeLessThan(2);
      await expect
        .poll(async () => {
          const owner = (await menuBounds.boundingBox())!,
            menu = (await page.getByRole("dialog", { name: "Letter browser", exact: true }).boundingBox())!;
          return Math.abs(owner.x + owner.width - menu.x - menu.width);
        })
        .toBeLessThan(2);
      const events = page.getByRole("dialog", { name: "Letter activity", exact: true });
      await expectShortMenuKeepsHeaderDocked(page, events, menuBounds, header);
      await page.setViewportSize({ width: 700, height: 260 });
      await expect
        .poll(async () => {
          const owner = (await menuBounds.boundingBox())!,
            menu = (await page.getByRole("dialog", { name: "Letter browser", exact: true }).boundingBox())!;
          return menu.height - owner.height;
        })
        .toBeLessThanOrEqual(1);
      const eventsBounds = (await events.boundingBox())!;
      await expect
        .poll(() =>
          events
            .locator('[data-scope="scroll-area"][data-part="viewport"]')
            .evaluateAll((nodes) => Math.max(0, ...nodes.map((node) => node.clientHeight))),
        )
        .toBeLessThanOrEqual(eventsBounds.height);
      await page.mouse.move(eventsBounds.x + 20, eventsBounds.y + eventsBounds.height / 2);
      await page.mouse.wheel(0, 1000);
      await expect(events.getByRole("option", { name: "Event 20", exact: true })).toBeInViewport({ ratio: 1 });
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");
      await page.setViewportSize({ width: 1600, height: 1000 });
      await expect(header).toHaveAttribute("aria-label", "Menu header dock");
      await expect(main.locator("[data-workbench-panel-menu]:visible")).toHaveCount(0);
      await header.getByRole("button", { name: "Open Main left menu", exact: true }).click();
      await expect(main.locator('[data-workbench-panel-menu="main-left-menu"]')).toBeVisible();
      await expect(main.locator('[data-workbench-panel-menu="main-right-menu"]')).toBeHidden();
      await header.getByRole("button", { name: "Open Main right menu", exact: true }).click();
      await expect(main.locator('[data-workbench-panel-menu="main-right-menu"]')).toBeVisible();
      await page.reload();
      await expect(header).toHaveAttribute("data-menu-header-position", "right");
      await expect
        .poll(() =>
          header
            .locator("[data-action-bar-item]")
            .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-action-bar-item"))),
        )
        .toEqual(order);
    } finally {
      await request.delete(`${uiOrigin}/v1/projects/${id}`);
    }
  },
);
