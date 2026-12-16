import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { EXTENSION_API_VERSION } from "pstdio-api-contracts/extension-kernel";
import { folderProjectInput } from "../helpers/folder-project";
import { uiOrigin } from "../ui-server";

// Critical risk: regrouping and actual page navigation must preserve keyboard access and the search query.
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
  await page.goto(`/projects/${project.id}`);
  await page.getByRole("option", { name: "Extensions", exact: true }).click();
  const panel = page.getByTestId("extensions-panel");
  const search = page
    .locator('[data-workbench-panel-header="main"]')
    .getByRole("textbox", { name: /Search extensions/ });
  await search.fill("Personal");
  const row = panel.getByTestId("extension-entry");
  await expect(row).toHaveCount(1);
  await expect(row.locator('[data-extension-author="me"]')).toContainText("Me");
  await expect(row.locator('[data-extension-scope="repo"]')).toContainText("This Project");
  await row.focus();
  await page.keyboard.press("Enter");
  const detail = page.getByTestId("extension-detail");
  await expect(detail).toBeVisible();
  const configure = detail.getByRole("button", { name: "Configure" });
  await configure.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("option", { name: "Personal tool", exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  const field = dialog.getByRole("textbox").filter({ visible: true }).last();
  await expect(field).toHaveValue("Initial");
  await field.fill("Custom");
  await dialog.getByRole("button", { name: /^Close / }).click();
  await expect(configure).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(detail.getByRole("checkbox")).toBeFocused();
  await page
    .getByRole("navigation", { name: "breadcrumb" })
    .getByRole("button", { name: "Extensions", exact: true })
    .click();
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
  await page.getByRole("option", { name: "Settings", exact: true }).click();
  await dialog.getByRole("option", { name: "Personal tool", exact: true }).click();
  await expect(field).toHaveValue("Custom");
});
