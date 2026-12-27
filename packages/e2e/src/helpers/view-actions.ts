import type { Page } from "@playwright/test";

// The released extensions still publish legacy slots. Exercise whichever
// package is installed, scoping both paths to the active content owner.
export const inlineActions = (page: Page, region = "main") =>
  page.locator(`[data-workbench-panel="${region}"] [data-view-content]:visible [data-view-action]:visible`);

export const viewAction = (page: Page, name: string, region = "main") =>
  page
    .locator(`[data-workbench-panel="${region}"] [data-view-content]:visible`)
    .getByRole("button", { name, exact: true })
    .or(page.locator('[role="menu"][data-state="open"]').getByRole("menuitem", { name, exact: true }));

export const openViewActions = async (page: Page, region = "main") => {
  const trigger = page.locator(
    region === "main"
      ? "[data-view-location]:visible"
      : `[data-workbench-panel-header="${region}"] [role="tab"][aria-selected="true"]`,
  );
  await inlineActions(page, region).or(trigger).first().waitFor();
  if (!(await inlineActions(page, region).count()))
    await trigger.click({ button: region === "main" ? "left" : "right" });
};
