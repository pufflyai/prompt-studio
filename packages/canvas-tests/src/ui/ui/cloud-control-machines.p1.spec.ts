import { expect, test } from "@playwright/test";
import { openCanvasPreview } from "../preview";

test("the Machines table keeps all rows reachable and preserves row actions", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "extensions/cloud-control/src/deployed-machines-table.canvas.tsx#Machines",
  );
  const table = preview.getByRole("table");
  const active = table.getByRole("row", { name: /Web preview/ });
  const completed = table.getByRole("row", { name: /Completed test run/ });
  const action = preview.getByRole("status", { name: "Selected machine action" });

  await expect(active).toContainText("web-preview@2");
  await active.press("Enter");
  await expect(action).toHaveText("Opened Web preview");
  await active.press("ArrowDown");
  await expect(completed).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(action).toHaveText("Opened Completed test run");
  await expect(completed.getByRole("button", { name: "Row actions" })).toHaveCount(0);

  await active.getByRole("button", { name: "Row actions" }).click();
  await preview.getByRole("menuitem", { name: "Shut down" }).click();
  await expect(action).toHaveText("Requested shutdown for Web preview");

  const last = table.getByRole("row", { name: /Archived workspace 30/ });
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport();
  await expect(last.getByRole("cell", { name: "test-runner", exact: true })).toBeVisible();
  await expect(preview.getByRole("button", { name: "Go to next page" })).toHaveCount(0);
});

test("the Machines table filters State and Template through the native Filter", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "extensions/cloud-control/src/deployed-machines-table.canvas.tsx#Machines",
  );
  const table = preview.getByRole("table");
  await expect(table.getByRole("row", { name: /Completed test run/ })).toBeVisible();
  await expect(preview.getByRole("button", { name: "All states", exact: true })).toHaveCount(0);

  const picker = preview.getByTestId("filter-menu");
  await preview.getByRole("button", { name: "Filter", exact: true }).click();
  await picker.getByRole("button", { name: "State", exact: true }).click();
  await picker.getByRole("textbox", { name: "Value", exact: true }).fill("Ready");
  await picker.getByRole("button", { name: "Apply filter" }).click();
  await expect(table.getByRole("row", { name: /Web preview/ })).toBeVisible();
  await expect(table.getByRole("row", { name: /Completed test run/ })).toHaveCount(0);

  await preview.getByRole("button", { name: "Filter", exact: true }).click();
  await picker.getByRole("button", { name: "Template", exact: true }).click();
  await picker.getByRole("textbox", { name: "Value", exact: true }).fill("missing-template");
  await picker.getByRole("button", { name: "Apply filter" }).click();
  await expect(preview.getByText("No workspaces match these filters.")).toBeVisible();
});

test("the Machines table folds rows into native Template groups", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "extensions/cloud-control/src/deployed-machines-table.canvas.tsx#Machines",
  );
  await preview.getByRole("button", { name: "Display settings" }).click();
  await preview.getByRole("button", { name: /Grouping/ }).click();
  await preview.getByRole("menuitem", { name: "Template", exact: true }).click();
  await preview.getByRole("button", { name: "Display settings" }).click();

  const group = preview.getByTestId("data-table-group-row").getByRole("button", { name: "test-runner 31" });
  await expect(group).toHaveAttribute("aria-expanded", "true");
  await group.click();
  await expect(group).toHaveAttribute("aria-expanded", "false");
  await expect(preview.getByRole("row", { name: /Completed test run/ })).toHaveCount(0);
});

test("Cloud Control logs retry the older page without removing loaded rows", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "extensions/cloud-control/src/deployed-machines-table.canvas.tsx#ServiceLogs",
  );
  const logs = preview.getByRole("table", { name: "Service logs" });
  const newest = logs.getByRole("cell", { name: "Synthetic request failure 1", exact: true });
  const oldest = logs.getByRole("cell", { name: "Older synthetic service failure" });

  await expect(newest).toBeVisible();
  await expect(oldest).toHaveCount(0);
  await logs.getByRole("cell", { name: "Synthetic request failure 40" }).scrollIntoViewIfNeeded();
  const retry = preview.getByRole("button", { name: "Retry" });
  await expect(retry).toBeVisible();
  const dismiss = preview.getByRole("button", { name: "Dismiss" });
  await dismiss.scrollIntoViewIfNeeded();
  const viewport = preview.locator('[data-scope="scroll-area"][data-part="viewport"]').filter({ has: logs });
  const readingPosition = await viewport.evaluate((element) => element.scrollTop);
  await dismiss.click();
  await expect(preview.getByText("Service logs are temporarily unavailable.")).not.toBeVisible();
  await expect(retry).toBeFocused();
  await expect.poll(() => viewport.evaluate((element) => element.scrollTop)).toBe(readingPosition);
  await expect(newest).toBeAttached();
  await retry.click();
  await expect(oldest).toBeVisible();
  await expect(oldest).toBeInViewport();
  await expect(newest).toBeAttached();
});

test("Machines keeps both actions reachable while searching in a narrow pane", async ({ page }) => {
  const preview = await openCanvasPreview(
    page,
    "extensions/cloud-control/src/deployed-machines-table.canvas.tsx#Machines",
  );
  await preview.owner().evaluate((iframe) => {
    iframe.style.width = "320px";
  });
  await preview.getByRole("button", { name: "Search this view" }).click();
  const search = preview.getByRole("textbox", { name: "Search this view" });
  await search.fill("web");
  const action = preview.getByRole("status", { name: "Selected machine action" });
  for (const label of ["Launch workspace", "Refresh"]) {
    const button = preview.getByRole("button", { name: label });
    await expect(button).toBeInViewport({ ratio: 0.99 });
    await button.click();
    await expect(action).toHaveText(label.split(" ")[0]);
    await expect(search).toHaveValue("web");
  }
});
