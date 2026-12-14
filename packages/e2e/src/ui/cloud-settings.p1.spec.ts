import { expect, test } from "@playwright/test";
import { folderProjectInput } from "../helpers/folder-project";
import { uiOrigin } from "../ui-server";

test("Cloud offers sign-in immediately and keeps deployment selection under Advanced settings", async ({
  page,
  request,
}) => {
  const response = await request.post(`${uiOrigin}/v1/projects`, {
    data: folderProjectInput({ name: "Cloud settings" }),
  });
  expect(response.ok()).toBe(true);
  const project = await response.json();

  await page.addInitScript(() => localStorage.setItem("onboarding-complete", "true"));
  await page.route("**/v1/account", (route) =>
    route.fulfill({ status: 500, json: { error: "Account status unavailable" } }),
  );
  await page.route("**/v1/account/deployment", (route) =>
    route.fulfill({
      json: {
        deploymentOrigin: "https://saved.example.test",
        managerOrigin: "https://saved.example.test/accounts",
        activeManagerOrigin: "https://other.example.test/accounts",
      },
    }),
  );
  await page.goto(`/projects/${project.id}/`);
  await expect(page.locator("footer").getByRole("button", { name: "Cloud sync", exact: true })).toHaveCount(0);
  await page.getByRole("option", { name: "Settings", exact: true }).click();
  await page
    .getByRole("region", { name: "Settings navigation" })
    .getByRole("option", { name: "Cloud settings", exact: true })
    .click();
  await expect(page.getByText("Account status unavailable", { exact: true }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign in with Google" })).toHaveCount(0);
  await page.unroute("**/v1/account");
  await page.getByRole("button", { name: "Retry", exact: true }).first().click();
  await expect(page.getByRole("checkbox", { name: "Enable Cloud on this device" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Sign in with Google" })).toBeVisible();
  await page.getByRole("button", { name: "Advanced", exact: true }).click();
  const url = page.getByRole("textbox", { name: "Deployment URL" });
  await expect(url).toHaveValue("https://saved.example.test");
  const save = page.getByRole("button", { name: "Save", exact: true });
  await expect(save).toBeEnabled();
  await save.click();
  const confirm = page.getByRole("button", { name: "Sign out and switch deployment", exact: true });
  await expect(confirm).toBeVisible();
  await page.unroute("**/v1/account/deployment");
  await url.fill("http://invalid.example.test");
  await save.click();
  await confirm.click();
  await expect(page.getByRole("alert")).toBeVisible();
  const microsoft = page.getByRole("button", { name: "Sign in with Microsoft" });
  await expect(microsoft).toBeVisible();
  await page.route("**/v1/account/login", (route) =>
    route.fulfill({ status: 400, json: { error: "Microsoft sign-in is unavailable." } }),
  );
  await microsoft.click();
  await expect(page.getByRole("alert")).toContainText("Microsoft sign-in is unavailable.");
});

test("a relay disconnect during first download shows Offline and offers retry", async ({ page, request }) => {
  const response = await request.post(`${uiOrigin}/v1/projects`, {
    data: folderProjectInput({ name: "Interrupted Cloud download" }),
  });
  expect(response.ok()).toBe(true);
  const { id } = await response.json();
  await page.addInitScript(() => localStorage.setItem("onboarding-complete", "true"));
  await page.route("**/v1/account", (route) =>
    route.fulfill({
      json: {
        login: {
          accountId: "alex",
          deviceId: "device",
          managerOrigin: "https://accounts.example.test",
          relayOrigin: "https://relay.example.test",
        },
        cloudProjects: [id],
        cloudProjectsLoaded: true,
        features: { relay: true },
      },
    }),
  );
  await page.route(`**/v1/account/projects/${id}/sync*`, (route) =>
    route.fulfill({
      json: {
        state: "first-download-incomplete",
        offlineReady: false,
        sources: [
          {
            id: "core",
            name: "Project information",
            canRetry: true,
            connected: false,
            busy: false,
            downloaded: false,
            pending: false,
            phase: "synchronizing-records",
            files: [],
          },
        ],
      },
    }),
  );
  await page.goto(`/projects/${id}/`);
  const status = page.locator("footer").getByRole("button", { name: "Cloud sync", exact: true });
  await expect(status).toHaveText("Offline");
  await status.click();
  const widget = page.getByRole("dialog", { name: "Cloud sync", exact: true });
  await expect(widget.getByRole("button", { name: "Retry sync", exact: true })).toBeVisible();
  await expect(widget.getByText("Online devices", { exact: true })).toBeHidden();
});
