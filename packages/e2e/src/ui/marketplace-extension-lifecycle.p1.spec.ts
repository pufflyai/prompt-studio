import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { folderProjectInput } from "../helpers/folder-project";
import { expect, test } from "../scripts/automation-test";
import { uiOrigin as apiBase } from "../ui-server";

const bypassOnboarding = async (page: import("@playwright/test").Page, projectId: string) => {
  await page.addInitScript((selectedProjectId: string) => {
    localStorage.setItem("onboarding-complete", "true");
    localStorage.setItem("dashboard-wb2:selected-project:global", selectedProjectId);
    localStorage.setItem(
      `pstdio-project-settings/projects/${selectedProjectId}/values`,
      JSON.stringify({ state: { sessionModalState: "closed" }, version: 0 }),
    );
  }, projectId);
};

const createRepo = () => {
  const home = process.env.E2E_HOME;
  if (!home) throw new Error("E2E_HOME is required for marketplace extension tests.");
  const repoPath = join(home, `marketplace-extension-${Date.now()}-${process.pid}`);
  mkdirSync(repoPath, { recursive: true });
  const initialized = spawnSync("git", ["init"], { cwd: repoPath, encoding: "utf8" });
  if (initialized.status !== 0) throw new Error(initialized.stderr || initialized.stdout);
  return repoPath;
};

const openExtensions = async (page: import("@playwright/test").Page, projectId: string) => {
  await bypassOnboarding(page, projectId);
  await page.goto(`/projects/${projectId}`);
  await page.getByRole("option", { name: "Extensions", exact: true }).click();
  await expect(page.getByTestId("extensions-panel")).toBeVisible();
};

const holdProjectExtensionReads = async (page: import("@playwright/test").Page, projectId: string) => {
  const pattern = `**/v1/projects/${projectId}/extensions**`;
  const held: import("@playwright/test").Route[] = [];
  let holding = true;
  const handleRoute = async (route: import("@playwright/test").Route) => {
    const request = route.request();
    const pathname = new URL(request.url()).pathname;
    const shouldHold =
      request.method() === "GET" &&
      (pathname === `/v1/projects/${projectId}/extensions` ||
        pathname.endsWith("/extensions/ui") ||
        pathname.endsWith("/contributions"));
    if (holding && shouldHold) {
      held.push(route);
      return;
    }
    await route.continue();
  };
  await page.route(pattern, handleRoute);

  return {
    wait: () =>
      expect
        .poll(() => held.length, { message: "background extension reconciliation was not requested" })
        .toBeGreaterThan(0),
    release: async () => {
      holding = false;
      await Promise.all(held.splice(0).map((route) => route.continue()));
      await page.unroute(pattern, handleRoute);
    },
  };
};

const createProject = async (request: import("@playwright/test").APIRequestContext) => {
  const projectResponse = await request.post(`${apiBase}/v1/projects`, {
    data: folderProjectInput({ name: `Marketplace extension ${Date.now()}` }, createRepo()),
  });
  expect(projectResponse.ok()).toBe(true);
  return (await projectResponse.json()) as { id: string };
};

const holdMarketplace = async (page: import("@playwright/test").Page, projectId: string) => {
  const resume = Promise.withResolvers<void>();
  let requested = false;
  await page.route(`**/v1/projects/${projectId}/extensions*`, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/extensions") && !url.searchParams.has("installedOnly")) {
      requested = true;
      await resume.promise;
    }
    await route.continue();
  });
  return { wait: () => expect.poll(() => requested).toBe(true), release: () => resume.resolve() };
};

test("opens installed extensions while the marketplace is unreachable", async ({ page, request }) => {
  const project = await createProject(request);
  const marketplace = await holdMarketplace(page, project.id);
  try {
    await openExtensions(page, project.id);
    await marketplace.wait();
    await page.getByTestId("extension-entry").filter({ hasText: "Automation fixture" }).click();
    await expect(page.getByRole("tab", { name: "Contributions", exact: true })).toBeVisible();
  } finally {
    marketplace.release();
  }
});

test("refreshes installed extensions when a previously loaded marketplace stops responding", async ({
  page,
  request,
}) => {
  const project = await createProject(request);
  const inventoryUrl = `${apiBase}/v1/projects/${project.id}/extensions`;
  const inventory = await request.get(`${inventoryUrl}?installedOnly=true`);
  expect(inventory.ok()).toBe(true);
  const { extensions } = (await inventory.json()) as { extensions: { id: string; displayName: string }[] };
  const fixture = extensions.find((extension) => extension.displayName === "Automation fixture")!;
  await openExtensions(page, project.id);
  await expect(page.getByTestId("extensions-group-available")).toBeVisible();
  const marketplace = await holdMarketplace(page, project.id);
  try {
    const response = await request.patch(`${inventoryUrl}/${fixture.id}`, { data: { enabled: false } });
    expect(response.ok()).toBe(true);
    await marketplace.wait();
    await expect(page.getByRole("checkbox", { name: "Toggle Automation fixture" })).not.toBeChecked();
  } finally {
    marketplace.release();
  }
});

// Critical risk: a connection-only extension must be configurable by keyboard without losing the detail page.
test("opens connection settings from Configure and returns focus to the extension", async ({ page, request }) => {
  const project = await createProject(request);
  await openExtensions(page, project.id);
  await page.getByTestId("extension-entry").filter({ hasText: "Automation fixture" }).click();
  const detail = page.getByTestId("extension-detail");
  const configure = detail.getByRole("button", { name: "Configure" });
  const attemptId = crypto.randomUUID();
  let status = "disconnected";
  let attempts = 0;
  await page.route(
    `**/v1/projects/${project.id}/extension-connections/test.automation/reports/oauth**`,
    async (route) => {
      const method = route.request().method();
      if (method === "POST") {
        status = ++attempts === 1 ? "authorizing" : "connected";
        return route.fulfill({
          json: { attemptId, userCode: "TEST-CODE", authorizationUrl: "https://example.test/verify" },
        });
      }
      if (method === "DELETE") {
        status = "disconnected";
        return route.fulfill({ status: 204 });
      }
      return route.fulfill({ json: status === "authorizing" ? { status, attemptId } : { status } });
    },
  );
  await configure.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("option", { name: "Automation fixture", exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(dialog.getByText("Reports", { exact: true })).toBeVisible();
  const connect = dialog.getByRole("button", { name: "Connect", exact: true, disabled: false });
  await connect.click();
  const code = dialog.getByText("TEST-CODE", { exact: true });
  await expect(code).toBeVisible();
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await dialog.getByRole("button", { name: "Copy code" }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe("TEST-CODE");
  await dialog.getByRole("button", { name: "Cancel sign-in" }).click();
  await expect(code).toBeHidden();
  await expect(connect).toBeEnabled();
  expect(status).toBe("disconnected");
  await connect.click();
  await dialog.getByRole("button", { name: "Disconnect", exact: true }).click();
  await expect(connect).toBeEnabled();
  expect(status).toBe("disconnected");
  await page.keyboard.press("Escape");
  await expect(configure).toBeFocused();
  await expect(detail.getByRole("tab", { name: "Contributions" })).toHaveAttribute("aria-selected", "true");
});

// Critical risk: users must be able to remove access without running a disabled extension.
test("disabled extensions keep saved sign-in removal in Settings", async ({ page, request }) => {
  const project = await createProject(request);
  const base = `${apiBase}/v1/projects/${project.id}`;
  const origin = "https://archive.example.test";
  const saved = await request.put(`${base}/extension-connections/test.automation/archive`, {
    data: { baseUrl: origin, secret: "test-credential" },
  });
  expect(saved.ok(), await saved.text()).toBe(true);
  await openExtensions(page, project.id);
  const toggle = page.getByRole("checkbox", { name: "Toggle Automation fixture" });
  await toggle.focus();
  await page.keyboard.press("Space");
  await expect(toggle).not.toBeChecked();
  await page.getByTestId("extension-entry").filter({ hasText: "Automation fixture" }).click();
  const configure = page.getByTestId("extension-detail").getByRole("button", { name: "Configure" });
  await expect(configure).toBeVisible();
  await configure.click();
  const dialog = page.getByRole("dialog");
  const revoke = dialog.getByRole("button", { name: origin });
  await expect(revoke).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Connect", exact: true })).toHaveCount(0);
  await revoke.click();
  await expect(revoke).toHaveCount(0);
  const list = await request.get(`${base}/extension-connections`);
  expect((await list.json()).savedSignIns).not.toContainEqual(expect.objectContaining({ origin }));
  const disconnected = page.waitForResponse(
    (response) => response.request().method() === "DELETE" && response.url().includes("/test.automation/reports/oauth"),
  );
  await dialog.getByRole("button", { name: "Disconnect", exact: true }).click();
  expect((await disconnected).ok()).toBe(true);
  await expect(dialog.getByRole("button", { name: "Disconnect", exact: true })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(configure).toBeFocused();
  await expect(toggle).not.toBeChecked();
});

// Critical risk: a schedule change must survive navigation and a fresh read of project schedules.
test("project automation settings persist each switch independently", async ({ page, request }) => {
  const project = await createProject(request);
  await bypassOnboarding(page, project.id);
  await page.goto(`/projects/${project.id}/`);
  const open = async () => {
    await page.getByRole("option", { name: "Settings", exact: true }).click();
    await page.getByRole("option", { name: "Automations", exact: true }).click();
  };
  await open();
  const group = page.getByRole("region", { name: "Automation fixture", exact: true });
  const heartbeat = group.getByRole("checkbox", { name: "Contract heartbeat" });
  const status = group.getByRole("checkbox", { name: "Contract status check" });
  await expect(heartbeat).toBeChecked();
  const waitForSave = () =>
    page.waitForResponse(
      (response) => response.request().method() === "PATCH" && response.url().includes("/automations/"),
    );
  const reads = await holdProjectExtensionReads(page, project.id);
  try {
    const saved = waitForSave();
    await group.getByText("Contract heartbeat", { exact: true }).click();
    expect((await saved).ok()).toBe(true);
    await reads.wait();
    await page.getByRole("option", { name: "Appearance", exact: true }).click();
    await page.getByRole("option", { name: "Automations", exact: true }).click();
    await expect(heartbeat).not.toBeChecked();
    await expect(status).toBeChecked();
  } finally {
    await reads.release();
  }
  await page.getByRole("button", { name: "Close Automations" }).click();
  await expect(group).toBeHidden();
  const metadata = await request.get(`${apiBase}/v1/projects/${project.id}/extensions/ui`);
  expect(metadata.ok()).toBe(true);
  expect((await metadata.json()).automations).toContainEqual(
    expect.objectContaining({ extensionId: "test.automation", localId: "heartbeat", enabled: false }),
  );
  await open();
  await expect(heartbeat).not.toBeChecked();
  const restored = waitForSave();
  await heartbeat.press("Space");
  expect((await restored).ok()).toBe(true);
  await expect(heartbeat).toBeChecked();
});

test("automation settings keep keyboard focus, queue the latest choice and recover a rejected save", async ({
  page,
  request,
}) => {
  const project = await createProject(request);
  await bypassOnboarding(page, project.id);
  await page.goto(`/projects/${project.id}/`);
  await page.getByRole("option", { name: "Settings", exact: true }).click();
  await page.getByRole("option", { name: "Automations", exact: true }).click();
  const group = page.getByRole("region", { name: "Automation fixture", exact: true });
  const heartbeat = group.getByRole("checkbox", { name: "Contract heartbeat" });
  const status = group.getByRole("checkbox", { name: "Contract status check" });
  const first = Promise.withResolvers<import("@playwright/test").Route>();
  const writes: boolean[] = [];
  await page.route("**/automations/**", async (route) => {
    writes.push(route.request().postDataJSON().enabled);
    if (writes.length === 1) return first.resolve(route);
    if (writes.length === 2) return route.continue();
    await route.fulfill({ status: 400, json: { error: "Could not save this schedule" } });
  });
  await expect(heartbeat).toBeChecked();
  await heartbeat.press("Space");
  const held = await first.promise;
  try {
    await expect(heartbeat).not.toBeChecked();
    await expect(heartbeat).toBeFocused();
    await expect(status).toBeEnabled();
    await page.keyboard.press("Space");
    await expect(heartbeat).toBeChecked();
    expect(writes).toEqual([false]);
  } finally {
    await held.continue();
  }
  await expect.poll(() => writes).toEqual([false, true]);
  await page.keyboard.press("Space");
  await expect(group.getByRole("alert")).toContainText("Could not save this schedule");
  await expect(heartbeat).toBeChecked();
  await expect(heartbeat).toBeFocused();
});
