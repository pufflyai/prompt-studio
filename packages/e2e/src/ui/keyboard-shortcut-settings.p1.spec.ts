import { expect, test } from "@playwright/test";
import { folderProjectInput } from "../helpers/folder-project";
import { homePage } from "../helpers/home-loading";

test("an edited direct shortcut opens Help after reload and can be restored", async ({ page, request }) => {
  const response = await request.post("/v1/projects", { data: folderProjectInput({ name: "Shortcut preferences" }) });
  expect(response.ok()).toBe(true);
  const { id } = await response.json();
  await page.addInitScript(() => {
    if (window === window.top) localStorage.setItem("onboarding-complete", "true");
  });
  await page.goto(`/projects/${id}/`);
  const help = page.getByRole("button", { name: "Help", exact: true });
  const closeRuntime = page.getByRole("button", { name: "Close Runtime", exact: true });
  const closeShortcutSettings = page.getByRole("button", { name: "Close Keyboard shortcuts", exact: true });
  const focusHelp = async () => {
    // Closing the selected settings entry may reveal the Runtime entry that opened Settings.
    await expect(help.or(closeRuntime).first()).toBeVisible();
    if (await closeRuntime.isVisible()) await closeRuntime.click();
    await expect(help).toBeVisible();
    await help.focus();
  };
  const editHelp = async () => {
    await page.getByRole("option", { name: "Settings", exact: true }).click();
    await page.getByRole("option", { name: "Keyboard shortcuts", exact: true }).click();
    await page.getByRole("button", { name: "Action Choose an action", exact: true }).click();
    await page.getByPlaceholder("Find an action…").fill("Keyboard shortcuts");
    await page.getByRole("menuitem", { name: "Keyboard shortcuts", exact: true }).click();
  };
  await editHelp();
  const shortcut = page.getByRole("textbox", { name: "Shortcut", exact: true });
  const save = page.getByRole("button", { name: "Save", exact: true });
  await expect(shortcut).toHaveValue("Mod+/");
  await shortcut.fill("Alt+Fooo");
  await save.click();
  await expect(page.getByText("Enter one combination, such as Alt+F9.")).toBeVisible();
  await shortcut.fill("Mod+,");
  await save.click();
  await expect(page.getByText("This shortcut opens Settings.")).toBeVisible();
  await shortcut.fill("Alt+Shift+space");
  await save.click();
  await expect(page.getByText(/Already assigned to /)).toBeVisible();
  await shortcut.fill("Alt+F9");
  await save.click();
  await expect(save).toHaveCount(0);
  await closeShortcutSettings.click();
  await focusHelp();
  await page.reload();
  // The project page boots with the restored layout, after the shell first renders Help.
  await expect(homePage(page)).toBeVisible();
  if (await closeShortcutSettings.isVisible()) await closeShortcutSettings.click();
  await focusHelp();
  const search = page.getByRole("textbox", { name: "Search keyboard shortcuts" });
  await page.keyboard.press("ControlOrMeta+/");
  await expect(search).toHaveCount(0);
  await page.keyboard.press("Alt+F9");
  await expect(search).toBeVisible();
  await search.fill("Keyboard shortcuts");
  await expect(page.getByRole("group", { name: "Keyboard shortcuts", exact: true }).locator("kbd").last()).toHaveText(
    "F9",
  );
  await page.keyboard.press("Escape");
  await editHelp();
  await expect(shortcut).toHaveValue("Alt+F9");
  await page.getByRole("button", { name: "Restore default", exact: true }).click();
  await save.click();
  await expect(save).toHaveCount(0);
  await closeShortcutSettings.click();
  await focusHelp();
  await page.keyboard.press("ControlOrMeta+/");
  await expect(search).toBeVisible();
});
