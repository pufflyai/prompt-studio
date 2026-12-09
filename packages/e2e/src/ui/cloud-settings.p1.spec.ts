import { expect, test } from "@playwright/test";
import { folderProjectInput } from "../helpers/folder-project";
import { uiOrigin } from "../ui-server";

test("Cloud is opt-in and its account manager URL lives under Advanced settings", async ({ page, request }) => {
  const response = await request.post(`${uiOrigin}/v1/projects`, {
    data: folderProjectInput({ name: "Cloud settings" }),
  });
  expect(response.ok()).toBe(true);
  const project = await response.json();
  const endpoint = `${uiOrigin}/v1/account/cloud-preferences`;
  const previous = await (await request.get(endpoint)).json();
  await request.patch(endpoint, { data: { enabled: false } });
  try {
    await page.addInitScript(() => localStorage.setItem("onboarding-complete", "true"));
    await page.goto(`/projects/${project.id}/`);
    await expect(page.locator("footer").getByRole("button", { name: "Cloud sync", exact: true })).toHaveCount(0);
    await page.getByRole("option", { name: "Settings", exact: true }).click();
    await page
      .getByRole("region", { name: "Settings navigation" })
      .getByRole("option", { name: "Cloud", exact: true })
      .click();
    const toggle = page.getByRole("checkbox", { name: "Enable Cloud on this device" });
    await expect(toggle).not.toBeChecked();
    await expect(page.getByRole("button", { name: "Sign in with Google" })).toHaveCount(0);
    await page.getByRole("button", { name: "Advanced", exact: true }).click();
    const url = page.getByRole("textbox", { name: "Account manager URL" });
    await url.fill("https://accounts.example.test/studio");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect
      .poll(async () => (await (await request.get(endpoint)).json()).managerOrigin)
      .toBe("https://accounts.example.test/studio");
    await toggle.press("Space");
    await expect(toggle).toBeChecked();
    await expect(page.getByRole("button", { name: "Sign in with Google" })).toBeVisible();
    await expect(page.locator("footer").getByRole("button", { name: "Cloud sync", exact: true })).toHaveCount(0);
    await toggle.press("Space");
    await expect(toggle).not.toBeChecked();
  } finally {
    await request.patch(endpoint, {
      data: { enabled: previous.enabled, managerOrigin: previous.managerOrigin || null },
    });
  }
});
