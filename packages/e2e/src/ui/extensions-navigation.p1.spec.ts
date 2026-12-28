import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { EXTENSION_API_VERSION } from "pst-api-contracts/extension-kernel";
import { folderProjectInput } from "../helpers/folder-project";
import { uiOrigin } from "../ui-server";

// Critical risk: regrouping and modal navigation must preserve keyboard access and the search query.
test("retains extension search and keyboard focus through details and enabled regrouping", async ({
  page,
  request,
}) => {
  const folder = join(process.env.E2E_HOME!, `extension-author-scope-${Date.now()}`);
  const source = join(folder, ".pstdio/extensions/personal-tool");
  mkdirSync(source, { recursive: true });
  writeFileSync(
    join(source, "package.json"),
    JSON.stringify({
      name: "personal-tool",
      displayName: "Personal tool",
      publisher: "e2e",
      version: "0.0.1",
      main: "./extension.ts",
      engines: { pstdio: `^${EXTENSION_API_VERSION}` },
    }),
  );
  writeFileSync(
    join(source, "extension.ts"),
    `export default {
    settings: { properties: { label: { type: "string", scope: "project", title: "Personal label", default: "Initial" } } }
  };`,
  );
  const created = await request.post(`${uiOrigin}/v1/projects`, {
    data: folderProjectInput({ name: "Extension authors" }, folder),
  });
  expect(created.ok()).toBe(true);
  const project = (await created.json()) as { id: string };
  await page.addInitScript((id) => {
    localStorage.setItem("onboarding-complete", "true");
    localStorage.setItem("dashboard-wb2:selected-project:global", id);
  }, project.id);
  await page.goto(`/projects/${project.id}/extensions/pstdio.home/home`);
  const launcher = page.getByRole("option", { name: "Extensions", exact: true });
  await expect(launcher).toBeVisible();
  const originalUrl = page.url();
  await launcher.click();
  const modal = page.getByRole("dialog", { name: "Extensions", exact: true });
  const panel = modal.getByTestId("extensions-panel");
  const search = modal.getByRole("textbox", { name: /Search extensions/ });
  await search.fill("Personal");
  const row = panel.getByTestId("extension-entry");
  await expect(row).toHaveCount(1);
  await expect(row.locator('[data-extension-author="me"]')).toContainText("Me");
  await expect(row.locator('[data-extension-scope="repo"]')).toContainText("This Project");
  await row.focus();
  await page.keyboard.press("Enter");
  const detail = modal.getByTestId("extension-detail");
  await expect(detail).toBeVisible();
  const manage = detail.getByTestId("extension-manage");
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await manage.click();
  await page.getByRole("menuitem", { name: "Copy link" }).click();
  await expect(detail.getByText("Link copied", { exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain(project.id);
  await manage.click();
  await page.getByRole("menuitem", { name: "Configure", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("option", { name: "Personal tool", exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  const field = dialog.getByRole("textbox").filter({ visible: true }).last();
  await expect(field).toHaveValue("Initial");
  await field.fill("Custom");
  await dialog.getByRole("button", { name: /^Close / }).click();
  await expect(manage).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(detail.getByRole("checkbox")).toBeFocused();
  const group = detail.getByRole("button", { name: /^Keyboard shortcuts/ });
  await expect(group).toHaveAttribute("aria-expanded", "false");
  await group.focus();
  await page.keyboard.press("Enter");
  await expect(group).toHaveAttribute("aria-expanded", "true");
  const shortcuts = detail.getByRole("button", { name: "View all shortcuts" });
  await shortcuts.click();
  await expect(page.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(shortcuts).toBeFocused();
  await expect(page).toHaveURL(originalUrl);
  await modal.getByRole("button", { name: "Back to Extensions" }).click();
  await expect(search).toHaveValue("Personal");
  await expect(row).toBeFocused();
  const toggle = row.getByRole("checkbox");
  await toggle.focus();
  await page.keyboard.press("Space");
  await expect(toggle).not.toBeChecked();
  await expect(panel.getByTestId("extensions-group-installed")).toBeVisible();
  await expect(panel.getByTestId("extensions-group-enabled")).toHaveCount(0);
  await expect(toggle).toBeFocused();
  await page.keyboard.press("Space");
  await expect(toggle).toBeChecked();
  await expect(panel.getByTestId("extensions-group-enabled")).toBeVisible();
  await expect(toggle).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(modal).toBeHidden();
  await expect(page).toHaveURL(originalUrl);
  await page.keyboard.press("Alt+Shift+o");
  await expect(search).toHaveValue("Personal");
  await modal.getByRole("button", { name: "Close Extensions" }).click();
  await expect(modal).toBeHidden();
  await page.getByRole("option", { name: "Settings", exact: true }).click();
  await dialog.getByRole("option", { name: "Personal tool", exact: true }).click();
  await expect(field).toHaveValue("Custom");
  await page.goto(`/projects/${project.id}/extensions/e2e.personal-tool`);
  await expect(detail.getByText("Personal tool", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(modal).toBeHidden();
  await expect(page).toHaveURL(originalUrl);
});
