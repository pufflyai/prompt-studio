import { fixtureTest } from "../scripts/fixture-test";
import { expect, type Page, test } from "../scripts/playwright-test";

const panelTest = fixtureTest("panels", test);

import { folderProjectInput } from "../helpers/folder-project";
import { uiOrigin } from "../ui-server";

const panel = (page: Page, id: string) => page.locator(`[data-workbench-panel="${id}"]`);
const openTool = async (page: Page, id: "side" | "secondary", label: string) => {
  const show = page.getByRole("button", { name: id === "side" ? "Show Side Panel" : "Show Bottom Panel", exact: true });
  if (await show.isVisible()) await show.click();
  await page
    .locator(`[data-workbench-panel-header="${id}"]`)
    .getByRole("button", { name: "Add panel", exact: true })
    .click();
  await page.getByRole("menuitem", { name: label, exact: true }).click();
};
const prepare = async (page: Page) => {
  await page.addInitScript(() => {
    if (window === window.top) localStorage.setItem("onboarding-complete", "true");
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
};

panelTest(
  "an SDK-only viewer switches locally, reuses resources, replaces drafts and closes on deletion",
  async ({ page, request }) => {
    const created = await request.post(`${uiOrigin}/v1/projects`, {
      data: folderProjectInput({ name: "Panel viewers" }),
    });
    expect(created.ok()).toBe(true);
    const { id } = await created.json();
    try {
      await prepare(page);
      await page.goto(`/projects/${id}/extensions/test.panel-views/mailbox`);
      const main = panel(page, "main");
      const mainReader = main.frameLocator('iframe[title="Letter viewer"]:visible');
      await expect(mainReader.getByText("Viewing landing", { exact: true })).toBeVisible();
      await mainReader.getByRole("button", { name: "Switch to A", exact: true }).click();
      await expect(mainReader.getByText("Viewing A", { exact: true })).toBeVisible();
      const mainUrl = page.url();
      await openTool(page, "side", "New letter viewer");
      const side = panel(page, "side");
      const sideReader = side.frameLocator('iframe[title="Letter viewer"]:visible');
      await sideReader.getByRole("button", { name: "Switch to B", exact: true }).click();
      await expect(sideReader.getByText("Viewing B", { exact: true })).toBeVisible();
      await expect(page).toHaveURL(mainUrl);
      await expect(mainReader.getByText("Viewing A", { exact: true })).toBeVisible();
      // Home registers asynchronously. Until it is available a transfer
      // correctly falls back to the resource's parent page instead.
      await expect(page.getByRole("option", { name: "Home", exact: true })).toBeVisible();
      // A resource opens in one panel: switching to the one in Main moves it into the requesting viewer.
      await sideReader.getByRole("button", { name: "Switch to A", exact: true }).click();
      await expect(sideReader.getByText("Viewing A", { exact: true })).toBeVisible();
      await expect(
        page.getByRole("navigation", { name: "breadcrumb" }).getByText("Home", { exact: true }),
      ).toBeVisible();
      await expect(page).toHaveURL(new RegExp(`/projects/${id}/extensions/pstdio\\.home/home$`));
      await expect(main.locator('iframe[title="Letter viewer"]:visible')).toHaveCount(0);
      await openTool(page, "secondary", "Letter browser");
      const browser = panel(page, "secondary").frameLocator('iframe[title="Letter browser"]:visible');
      // Opening it in Main from a browser moves it back instead of opening a second copy.
      await browser.getByRole("button", { name: "Open A in Main", exact: true }).click();
      await expect(mainReader.getByText("Viewing A", { exact: true })).toBeVisible();
      await expect(page).toHaveURL(mainUrl);
      await expect(side.getByRole("tab", { name: "Letter A", exact: true })).toHaveCount(0);
      await openTool(page, "side", "New letter viewer");
      await sideReader.getByRole("button", { name: "Save letter", exact: true }).click();
      await expect(sideReader.getByText(/^Viewing saved-/)).toBeVisible();
      await expect(page).toHaveURL(mainUrl);
      await sideReader.getByRole("button", { name: "Delete letter", exact: true }).click();
      await expect(side.getByRole("tab", { name: /^Letter saved-/ })).toHaveCount(0);
      await expect(browser.getByRole("heading", { name: "Letter browser", exact: true })).toBeVisible();
      await mainReader.getByRole("button", { name: "Delete letter", exact: true }).click();
      await expect(mainReader.getByText("Viewing landing", { exact: true })).toBeVisible();
      await page.reload();
      await expect(mainReader.getByText("Viewing landing", { exact: true })).toBeVisible();
      await expect(side.getByRole("tab", { name: /^Letter saved-/ })).toHaveCount(0);
    } finally {
      await request.delete(`${uiOrigin}/v1/projects/${id}`);
    }
  },
);

panelTest(
  "a reusable viewer moved into a collection stays in that collection when selected and switched",
  async ({ page, request }) => {
    const created = await request.post(`${uiOrigin}/v1/projects`, {
      data: folderProjectInput({ name: "Collection viewer" }),
    });
    expect(created.ok()).toBe(true);
    const { id } = await created.json();
    try {
      await prepare(page);
      await page.goto(`/projects/${id}/extensions/test.panel-views/collection`);
      await expect(panel(page, "main").getByRole("tab", { name: "Letter browser", exact: true })).toBeVisible();
      await openTool(page, "side", "New letter viewer");
      const side = panel(page, "side");
      const source = side.getByRole("tab", { name: /^Letter draft-/ });
      await expect(source).toBeVisible();
      await source.click({ button: "right" });
      await page.getByRole("menuitem", { name: "Move to Main", exact: true }).click();
      const main = panel(page, "main");
      const moved = main.getByRole("tab", { name: /^Letter draft-/ });
      await expect(moved).toBeVisible();
      await moved.click();
      const collectionUrl = `/projects/${id}/extensions/test.panel-views/collection`;
      await expect(page).toHaveURL(collectionUrl);
      const reader = main.frameLocator('iframe[title="Letter viewer"]:visible');
      await reader.getByRole("button", { name: "Switch to B", exact: true }).click();
      await expect(reader.getByText("Viewing B", { exact: true })).toBeVisible();
      await expect(main.getByRole("tab", { name: "Letter B", exact: true })).toHaveAttribute("aria-selected", "true");
      await expect(page).toHaveURL(collectionUrl);
    } finally {
      await request.delete(`${uiOrigin}/v1/projects/${id}`);
    }
  },
);
