import { expect, test } from "@playwright/test";
import { folderProjectInput } from "../helpers/folder-project";
import { uiOrigin } from "../ui-server";

test.use({ locale: "en-US" });

test("workbench controls follow a saved language after reload and can return to the system language", async ({
  page,
  request,
}) => {
  const response = await request.post(`${uiOrigin}/v1/projects`, {
    data: folderProjectInput({ name: "Workbench language" }),
  });
  expect(response.ok()).toBe(true);
  const project = await response.json();
  await page.goto(`/projects/${project.id}/`);
  await page.getByRole("option", { name: "Settings", exact: true }).click();
  await page.getByRole("option", { name: "Appearance", exact: true }).click();
  await page.getByRole("button", { name: "Language Use system language", exact: true }).click();
  await page.getByRole("menuitemradio", { name: "Svenska", exact: true }).click();
  await expect(page.getByText("Språk", { exact: true })).toBeVisible();
  await expect(page.getByRole("option", { name: "Kortkommandon", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Utseende", exact: true })).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Utseende", exact: true })).toBeVisible();

  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "sv");
  const appearance = page.getByRole("option", { name: "Utseende", exact: true });
  const settings = page.getByRole("option", { name: "Inställningar", exact: true });
  await expect(appearance.or(settings).filter({ visible: true }).first()).toBeVisible();
  if (!(await appearance.isVisible())) await settings.click();
  await expect(page.getByRole("option", { name: "Kortkommandon", exact: true })).toBeVisible();
  await appearance.click();
  await page.getByRole("button", { name: "Språk Svenska", exact: true }).click();
  await page.getByRole("menuitemradio", { name: "Följ systemet", exact: true }).click();

  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
});
