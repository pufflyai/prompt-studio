import type { Page } from "@playwright/test";

/** An action of the shown view: a button that the view places, or an entry of the open menu. */
export const viewAction = (page: Page, name: string, region = "main") =>
  page
    .locator(`[data-workbench-panel="${region}"] [data-view-content]:visible`)
    .getByRole("button", { name, exact: true })
    .or(page.locator('[role="menu"][data-state="open"]').getByRole("menuitem", { name, exact: true }));

/** Opens the menu of the resource that the region shows. Actions that a view places itself are buttons, so click those directly. */
export const openViewActions = (page: Page, region = "main") =>
  page
    .locator(
      region === "main"
        ? "[data-view-location]:visible"
        : `[data-workbench-panel-header="${region}"] [role="tab"][aria-selected="true"]`,
    )
    .click({ button: region === "main" ? "left" : "right" });
