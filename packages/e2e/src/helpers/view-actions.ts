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

/** Opens the menu when the actions are in one. With a name, it opens unless that action is a button in the view. */
export const openViewActions = async (page: Page, region = "main", name?: string) => {
  const inline = name
    ? inlineActions(page, region).and(page.getByRole("button", { name, exact: true }))
    : inlineActions(page, region);
  const trigger = page.locator(
    region === "main"
      ? "[data-view-location]:visible"
      : `[data-workbench-panel-header="${region}"] [role="tab"][aria-selected="true"]`,
  );
  await inlineActions(page, region).or(trigger).first().waitFor();
  if (!(await inline.count())) await trigger.click({ button: region === "main" ? "left" : "right" });
};
