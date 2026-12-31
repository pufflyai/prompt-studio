import { expect, type Page, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

const example =
  "packages/pstdio-workbench/src/react/renderers/file/native-markdown-file-editor.canvas.tsx#InternalLinks";
const modifier = process.platform === "darwin" ? "Meta" : "Control";

const openTicket = async (page: Page) => {
  const popups: string[] = [];
  page.context().on("page", (opened) => popups.push(opened.url()));
  const preview = await openCanvasPreview(page, example);
  await expect(preview.getByLabel("Current page")).toHaveText("ticket PS-1538");
  return { preview, popups };
};

// Critical: a ticket's Canvas link must open in the app; the desktop window blocks window.open.
test("the link popover opens a ticket's Canvas link inside the workbench", async ({ page }) => {
  const { preview, popups } = await openTicket(page);
  await preview.getByText("Open Canvas", { exact: true }).click();
  // A plain click edits: it places the cursor and shows the link popover.
  await expect(preview.getByLabel("Current page")).toHaveText("ticket PS-1538");
  await preview.locator(".link-editor a").click();
  await expect(preview.getByLabel("Current page")).toHaveText("design checkout-flow");
  expect(popups).toEqual([]);
});

test("Cmd/Ctrl+click opens a ticket's Canvas link inside the workbench", async ({ page }) => {
  const { preview, popups } = await openTicket(page);
  await preview.getByText("Open Canvas", { exact: true }).click({ modifiers: [modifier] });
  await expect(preview.getByLabel("Current page")).toHaveText("design checkout-flow");
  expect(popups).toEqual([]);
});

// Critical: a stale link must not let Canvas fall back to an unrelated canvas.
test("a link to a deleted canvas keeps the ticket open with a notice", async ({ page }) => {
  const { preview, popups } = await openTicket(page);
  await preview.getByText("Deleted canvas", { exact: true }).click({ modifiers: [modifier] });
  await expect(preview.getByLabel("Notices")).toHaveText("This page or document is unavailable in this project.");
  await expect(preview.getByLabel("Current page")).toHaveText("ticket PS-1538");
  expect(popups).toEqual([]);
});
