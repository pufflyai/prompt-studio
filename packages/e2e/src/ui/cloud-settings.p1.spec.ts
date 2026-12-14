import { expect, test } from "@playwright/test";
import { folderProjectInput } from "../helpers/folder-project";
import { uiOrigin } from "../ui-server";

test("Cloud status toggles and opens its app-wide settings with keyboard recovery", async ({ page, request }) => {
  // Critical: sign-in and account controls must remain reachable from the status item.
  const response = await request.post(`${uiOrigin}/v1/projects`, {
    data: folderProjectInput({ name: "Cloud settings" }),
  });
  expect(response.ok()).toBe(true);
  const project = await response.json();
  await page.addInitScript(() => localStorage.setItem("onboarding-complete", "true"));
  await page.goto(`/projects/${project.id}/`);
  const status = page.frameLocator('iframe[title="Prompt Studio Cloud"]');
  const detailsFrame = page.locator('iframe[title="Cloud details"]');
  const details = page.frameLocator('iframe[title="Cloud details"]');
  await expect(status.getByTestId("cloud-status-item")).toHaveText("Sign in");
  await expect(details.getByText("Sign in", { exact: true })).toHaveCount(1);
  await expect(detailsFrame).toBeHidden();
  await page.locator("footer").getByRole("button", { name: "Prompt Studio Cloud", exact: true }).click();
  await expect(details.getByRole("button", { name: "Cloud settings" })).toBeVisible();
  await page.locator("footer").getByRole("button", { name: "Prompt Studio Cloud", exact: true }).click();
  await expect(detailsFrame).toBeHidden();
  await page.locator("footer").getByRole("button", { name: "Prompt Studio Cloud", exact: true }).click();
  await details.getByRole("button", { name: "Cloud settings" }).click();
  const settings = page.frameLocator('iframe[title="Cloud settings"]');
  const signIn = settings.getByRole("button", { name: "Sign in", exact: true });
  await expect(signIn).toBeVisible();
  await expect(settings.getByRole("button", { name: "Sign in with Google", exact: true })).toBeHidden();
  await signIn.click();
  const providers = settings.getByRole("dialog", { name: "Sign in" });
  await expect(providers).toBeVisible();
  await expect(providers.getByRole("button", { name: "Sign in with Google", exact: true })).toBeVisible();
  await expect(providers.getByRole("button", { name: "Sign in with Microsoft", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(providers).toBeHidden();
  await expect(signIn).toBeFocused();
  await expect(settings.getByText("Not signed in", { exact: true })).toBeVisible();
  // Choosing a provider disables Sign in while the request runs; focus must come back once it is enabled.
  await page.route("**/v1/account/login", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 500));
    await route.fulfill({ status: 503, json: { error: "Sign-in is unavailable" } });
  });
  await signIn.press("Enter");
  await providers.getByRole("button", { name: "Sign in with Google", exact: true }).press("Enter");
  await expect(providers).toBeHidden();
  await expect(signIn).toBeEnabled();
  await expect(signIn).toBeFocused();
  await page.unroute("**/v1/account/login");
  await page.keyboard.press("Escape");
  await expect(page.locator('iframe[title="Cloud settings"]')).toBeHidden();
  await expect(status.getByTestId("cloud-status-item")).toBeVisible();
});
