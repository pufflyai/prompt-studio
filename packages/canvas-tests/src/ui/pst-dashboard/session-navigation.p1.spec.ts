import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

const source = "packages/pstdio-workbench/src/react/region/session-navigation.canvas.tsx#Interactive";
// Critical: empty navigation and single-view pages must remain usable drag destinations.
test("a header entry moves into an empty body and opens a side tab by dragging", async ({ page }) => {
  const preview = await openCanvasPreview(page, source);
  const row = preview.getByRole("option", { name: "Sessions", exact: true });
  await expect(row).toBeVisible();
  const start = (await row.boundingBox())!;
  await page.mouse.move(start.x + 30, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(start.x + 30, start.y + start.height + 15, { steps: 3 });
  const body = preview.locator("[data-tree-list-empty-drop-zone]");
  await expect(body).toBeVisible();
  const end = (await body.boundingBox())!;
  await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2, { steps: 8 });
  await expect(preview.locator("[data-ui-scope] [data-drag-image]")).toContainText("Sessions");
  await page.mouse.up();
  await expect(
    preview.getByRole("listbox").nth(1).getByRole("option", { name: "Sessions", exact: true }),
  ).toBeVisible();

  const side = preview.locator('[data-workbench-panel="side"]');
  await side.getByRole("button", { name: "Close Review session", exact: true }).click();
  const moved = (await row.boundingBox())!;
  await page.mouse.move(moved.x + 30, moved.y + moved.height / 2);
  await page.mouse.down();
  const header = preview.locator('[data-workbench-panel-header="side"]');
  await expect(header).toBeVisible();
  const target = (await header.boundingBox())!;
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 12 });
  await page.mouse.up();
  await expect(side.locator('[data-testid="session-content"]:visible')).toHaveText("Review session");
});

test("dropping a side conversation onto Main opens its session page", async ({ page }) => {
  const preview = await openCanvasPreview(page, source);
  const side = preview.locator('[data-workbench-panel="side"]');
  const tab = side.getByRole("tab", { name: /Review session/ });
  const from = (await tab.boundingBox())!;
  await page.mouse.move(from.x + 25, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x - 15, from.y + from.height / 2, { steps: 4 });
  const mainDrop = preview.locator('[data-workbench-tab-drop="main"]');
  await expect(mainDrop).toBeVisible();
  const target = (await mainDrop.boundingBox())!;
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 10 });
  await page.mouse.up();
  await expect(preview.locator('[data-workbench-panel="main"]').getByTestId("session-content")).toHaveText(
    "Review session",
  );
  await expect(tab).toHaveCount(0);
});

// Critical: a menu opened before the preview chord must show hints, and Create works away from Sessions.
test("an open menu updates shortcut hints and New session works from Notes", async ({ page }) => {
  const preview = await openCanvasPreview(page, source);
  await preview.getByRole("option", { name: "Sessions", exact: true }).click({ button: "right" });
  const item = preview.getByRole("menuitem", { name: "New session" });
  await expect(item).toBeVisible();
  await page.keyboard.down("ControlOrMeta");
  await page.keyboard.down("Alt");
  await expect(item.locator("kbd")).toHaveCount(0);
  await expect(preview.getByRole("tooltip").locator("kbd").getByText(/^S$/i).first()).toBeVisible();
  await page.keyboard.up("Alt");
  await page.keyboard.up("ControlOrMeta");
  await page.keyboard.press("Escape");
  await preview.getByRole("option", { name: "Notes", exact: true }).click();
  await page.keyboard.press("Alt+Shift+Space");
  await page.keyboard.press("c");
  await page.keyboard.press("s");
  await expect(preview.locator('[data-workbench-panel="main"]').getByTestId("session-content")).toHaveText(
    "New session",
  );
});

// Critical: a retained editor must not leave formatting controls over another page.
test("a retained editor hides its floating toolbar when navigating away", async ({ page }) => {
  const preview = await openCanvasPreview(page, source);
  await preview.getByRole("option", { name: "Notes", exact: true }).click();
  const editor = preview.locator('[contenteditable="true"]');
  await editor.click();
  await editor.press("ControlOrMeta+A");
  await expect(preview.getByRole("button", { name: "Bold", exact: true })).toBeVisible();
  await preview.getByRole("button", { name: "Navigate back", exact: true }).click();
  await expect(editor).toBeHidden();
  await expect(preview.getByRole("button", { name: "Bold", exact: true })).toBeHidden();
});

// Critical: dropping a resource into a tabless collection must open its page in Main.
test("page and panel resource rows dropped onto tabless Main open their resource page", async ({ page }) => {
  const preview = await openCanvasPreview(page, source);
  for (const label of ["Linked session", "Sessions"]) {
    await preview.getByRole("option", { name: "Tickets", exact: true }).click();
    const main = preview.locator('[data-workbench-panel="main"]');
    await expect(main).toContainText("Ticket collection");
    const row = preview.getByRole("option", { name: label, exact: true });
    const from = (await row.boundingBox())!;
    const to = (await main.boundingBox())!;
    await page.mouse.move(from.x + 25, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 });
    await page.mouse.up();
    await expect(main.getByTestId("session-content")).toHaveText("Review session");
    await expect(
      preview.locator('[data-workbench-panel="side"]').getByRole("tab", { name: "Review session", exact: true }),
    ).toHaveCount(0);
  }
});

// Critical: a tab strip must accept static and single-resource page entries without invalid pin intents.
test("Main tab headers open static and single-resource pages from navigation", async ({ page }) => {
  const preview = await openCanvasPreview(page, source);
  for (const label of ["Notes", "Sessions"]) {
    await preview.getByRole("option", { name: "Files", exact: true }).click();
    const header = preview.locator('[data-workbench-panel-header="main"]');
    await expect(header).toBeVisible();
    const from = (await preview.getByRole("option", { name: label, exact: true }).boundingBox())!;
    const to = (await header.boundingBox())!;
    await page.mouse.move(from.x + 25, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 });
    await page.mouse.up();
    const main = preview.locator('[data-workbench-panel="main"]');
    if (label === "Notes") await expect(main.locator('[contenteditable="true"]')).toBeVisible();
    else await expect(main.getByTestId("session-content")).toHaveText("Review session");
  }
});

// Critical: singleton collection tabs must not become stranded outside their owning page.
test("dropping the Tickets collection tab onto Main opens its page", async ({ page }) => {
  const preview = await openCanvasPreview(page, source);
  const tab = preview.locator('[data-workbench-panel="side"]').getByRole("tab", { name: /Tickets/ });
  const from = (await tab.boundingBox())!;
  await page.mouse.move(from.x + 25, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x - 15, from.y + from.height / 2, { steps: 4 });
  const mainDrop = preview.locator('[data-workbench-tab-drop="main"]');
  await expect(mainDrop).toBeVisible();
  const target = (await mainDrop.boundingBox())!;
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 10 });
  await page.mouse.up();
  await expect(preview.locator('[data-workbench-panel="main"]')).toContainText("Ticket collection");
  await expect(tab).toHaveCount(0);
});

// Critical: the session's resources must remain reachable through its own panel menu.
test("session resources use their panel menu and toggle from its opener", async ({ page }) => {
  const preview = await openCanvasPreview(page, source);
  await preview
    .locator('[data-workbench-panel="side"]')
    .getByRole("tab", { name: "Review session", exact: true })
    .click();
  const opener = preview.getByRole("button", { name: /^(Open|Close) Side right menu$/ });
  await opener.click();
  const menu = preview.getByRole("region", { name: "Side right menu", exact: true });
  await expect(menu.getByRole("option", { name: "Relationship test", exact: true })).toBeVisible();
  await opener.click();
  await expect(menu).not.toBeVisible();
  await opener.click();
  await expect(menu.getByRole("option", { name: "Relationship test", exact: true })).toBeVisible();
  await opener.click();
  await preview
    .locator('[data-workbench-panel="side"]')
    .getByRole("tab", { name: "Another session", exact: true })
    .click();
  await expect(opener).toHaveCount(0);
  await preview
    .locator('[data-workbench-panel="side"]')
    .getByRole("tab", { name: "Review session", exact: true })
    .click();
  await opener.click();
  await menu.getByRole("option", { name: "Relationship test", exact: true }).click();
  await expect(preview.locator('[data-workbench-panel="main"]')).toContainText("Ticket collection");
});

// Critical: adding a resource menu must leave ordinary message submission reachable.
test("the floating Side Panel leaves the session composer operable beside its resources", async ({ page }) => {
  // Fit the whole frame at native scale. In a scaled iframe, opening the floating
  // menu can scroll Main out of view and put its row outside the click target.
  await page.setViewportSize({ width: 1600, height: 1200 });
  const preview = await openCanvasPreview(page, source.replace("#Interactive", "#ComposerWithResources"));
  const main = preview.locator('[data-workbench-panel="main"]');
  const resource = main.getByRole("option", { name: "Relationship test", exact: true });
  await expect(resource).toBeHidden();
  await main.getByRole("button", { name: "Open Main right menu", exact: true }).click();
  await expect(resource).toBeVisible();
  await main.getByTestId("send-message-button").click();
  await expect(main.getByRole("status", { name: "Submitted follow-up" })).toHaveText("Check related resources");
  const before = (await main.boundingBox())!;
  await preview.getByRole("button", { name: "Show Side Panel", exact: true }).click();
  await preview.getByRole("button", { name: "Float Side Panel", exact: true }).click();
  const floating = preview.getByTestId("workbench-side-panel-floating");
  await expect(floating).toBeVisible();
  expect((await main.boundingBox())!.height).toBe(before.height);
  await floating.getByRole("tab", { name: "Review session", exact: true }).click();
  await floating.getByRole("button", { name: "Open Side right menu", exact: true }).click();
  await preview
    .getByRole("region", { name: "Side right menu", exact: true })
    .getByRole("option", { name: "Relationship test", exact: true })
    .click();
  await expect(main).toContainText("Ticket collection");
  // Tickets adds its closed Bottom divider; compare reattachment within the same page.
  const beforeReattach = (await main.boundingBox())!;
  await floating.getByRole("button", { name: "Reattach Side Panel", exact: true }).click();
  await expect(preview.getByTestId("workbench-side-panel-attached")).toBeVisible();
  await expect.poll(async () => (await main.boundingBox())!.height).toBe(beforeReattach.height);
});

// Critical: compound resource destinations must open from any page in Main.
test("a note dropped onto Main opens its page", async ({ page }) => {
  const preview = await openCanvasPreview(page, source);
  for (const destination of ["Tickets", "Files"]) {
    await preview.getByRole("option", { name: destination, exact: true }).click();
    const row = preview.getByRole("option", { name: "Sample note", exact: true });
    const main = preview.locator('[data-workbench-panel="main"]');
    const from = (await row.boundingBox())!;
    const to = (await main.boundingBox())!;
    await page.mouse.move(from.x + 25, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 });
    await page.mouse.up();
    await expect(main.locator('[contenteditable="true"]')).toBeVisible();
    await expect(main.getByRole("link", { name: "Sample note", exact: true })).toBeVisible();
  }
});

test("navigation rows move out of the way and Escape restores their positions", async ({ page }) => {
  const preview = await openCanvasPreview(page, source);
  const sessions = preview.getByRole("option", { name: "Sessions", exact: true });
  const notes = preview.getByRole("option", { name: "Notes", exact: true });
  const start = (await sessions.boundingBox())!;
  const end = (await notes.boundingBox())!;
  await page.mouse.move(start.x + 30, start.y + start.height / 2);
  await page.mouse.down();
  // Drifting sideways must not pull the row out of the list.
  await page.mouse.move(end.x + 90, end.y + end.height * 0.8, { steps: 10 });
  await expect.poll(async () => (await notes.boundingBox())!.y).toBeLessThan(end.y - end.height / 2);
  const image = preview.locator("[data-ui-scope] [data-drag-image]");
  await expect(image).toContainText("Sessions");
  await expect.poll(async () => (await image.boundingBox())!.y).toBeGreaterThan(start.y + start.height / 2);
  expect((await image.boundingBox())!.x).toBeCloseTo(start.x, 0);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(image).toHaveCount(0);
  await expect.poll(async () => (await notes.boundingBox())!.y).toBeCloseTo(end.y, 0);
});
