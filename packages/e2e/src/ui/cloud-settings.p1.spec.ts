import { expect, test } from "@playwright/test";
import { folderProjectInput } from "../helpers/folder-project";
import { uiOrigin } from "../ui-server";

test("Cloud offers sign-in immediately and keeps its account manager URL under Advanced settings", async ({
  page,
  request,
}) => {
  const response = await request.post(`${uiOrigin}/v1/projects`, {
    data: folderProjectInput({ name: "Cloud settings" }),
  });
  expect(response.ok()).toBe(true);
  const project = await response.json();
  const endpoint = `${uiOrigin}/v1/account/cloud-preferences`;
  const previous = await (await request.get(endpoint)).json();
  try {
    await page.addInitScript(() => localStorage.setItem("onboarding-complete", "true"));
    await page.goto(`/projects/${project.id}/`);
    await expect(page.locator("footer").getByRole("button", { name: "Cloud sync", exact: true })).toHaveCount(0);
    await page.getByRole("option", { name: "Settings", exact: true }).click();
    await expect(
      page
        .getByRole("region", { name: "Settings navigation" })
        .getByRole("option", { name: "Cloud settings", exact: true }),
    ).toHaveCount(1);
    await page
      .getByRole("region", { name: "Settings navigation" })
      .getByRole("option", { name: "Cloud settings", exact: true })
      .click();
    await expect(page.getByRole("checkbox", { name: "Enable Cloud on this device" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Sign in with Google" })).toBeVisible();
    await page.getByRole("button", { name: "Advanced", exact: true }).click();
    const url = page.getByRole("textbox", { name: "Account manager URL" });
    await url.fill("https://accounts.example.test/studio");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect
      .poll(async () => (await (await request.get(endpoint)).json()).managerOrigin)
      .toBe("https://accounts.example.test/studio");
    await expect(page.getByRole("button", { name: "Sign in with Google" })).toBeVisible();
    await expect(page.locator("footer").getByRole("button", { name: "Cloud sync", exact: true })).toHaveCount(0);
  } finally {
    await request.patch(endpoint, {
      data: { managerOrigin: previous.managerOrigin || null },
    });
  }
});

test("core Cloud settings stays available when optional team administration is disabled", async ({ page, request }) => {
  // Critical: unloading an extension must not remove the core sign-in group or duplicate its panel on reload.
  const response = await request.post(`${uiOrigin}/v1/projects`, {
    data: folderProjectInput({ name: "Core Cloud group" }),
  });
  expect(response.ok()).toBe(true);
  const project = await response.json();
  const catalog = await (await request.get(`/v1/projects/${project.id}/extensions`)).json();
  const cloud = catalog.extensions.find(
    (extension: { extensionId: string }) => extension.extensionId === "pstdio.cloud",
  );
  expect(cloud).toBeTruthy();
  const endpoint = `/v1/projects/${project.id}/extensions/${cloud.id}`;
  await page.addInitScript(() => localStorage.setItem("onboarding-complete", "true"));
  await page.goto(`/projects/${project.id}/`);
  await page.getByRole("option", { name: "Settings", exact: true }).click();
  const navigation = page.getByRole("region", { name: "Settings navigation" });
  const settings = navigation.getByRole("option", { name: "Cloud settings", exact: true });
  await expect(settings).toHaveCount(1);
  await settings.click();
  await expect(page.getByRole("button", { name: "Sign in with Google", exact: true })).toBeVisible();
  try {
    expect((await request.patch(endpoint, { data: { enabled: false } })).ok()).toBe(true);
    await expect(navigation.getByRole("option", { name: "Teams", exact: true })).toHaveCount(0);
    await expect(settings).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign in with Google", exact: true })).toBeVisible();
  } finally {
    expect((await request.patch(endpoint, { data: { enabled: true } })).ok()).toBe(true);
  }
  await expect(navigation.getByRole("option", { name: "Teams", exact: true })).toBeVisible();
  await expect(settings).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Sign in with Google", exact: true })).toBeVisible();
});
