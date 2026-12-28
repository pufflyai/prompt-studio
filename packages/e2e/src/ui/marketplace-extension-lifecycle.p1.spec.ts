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
    await expect(page.getByTestId("extension-detail").getByRole("heading", { name: "What’s included" })).toBeVisible();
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

// Critical risk: credentials must be reachable through Settings and stay masked after reopening.
test("configures a tool connection from Settings and returns to the extension", async ({ page, request }) => {
  const project = await createProject(request);
  await openExtensions(page, project.id);
  await page.getByTestId("extension-entry").filter({ hasText: "Automation fixture" }).click();
  const detail = page.getByTestId("extension-detail");
  await detail.getByTestId("extension-manage").click();
  await page.getByRole("menuitem", { name: "Configure", exact: true }).click();
  const reports = page.getByRole("group", { name: "Reports", exact: true });
  const form = page.getByRole("form", { name: "Reports", exact: true });
  const options = reports.getByRole("button", { name: "Reports options" });
  await expect(form).toBeHidden();
  await reports.getByRole("button", { name: "Connect", exact: true }).click();
  await form.getByLabel("Service URL").fill("https://reports.example.test");
  const credential = form.getByLabel("Credential", { exact: true });
  await expect(credential).toHaveAttribute("type", "password");
  await credential.fill("fixture-token");
  await form.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(form).toBeHidden();
  await expect(options).toBeVisible();
  await expect(reports.getByText("Not connected")).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(reports).toBeHidden();
  await expect(detail).toContainText("Automation fixture");
  await page.getByRole("button", { name: "Close Extensions", exact: true }).click();
  await page.getByRole("option", { name: "Settings", exact: true }).click();
  await page.getByRole("option", { name: "Automation fixture", exact: true }).click();
  await options.click();
  await page.getByRole("menuitem", { name: "Reconnect" }).click();
  await expect(credential).toHaveValue("");
  await form.getByRole("button", { name: "Cancel" }).click();
  await options.click();
  await page.getByRole("menuitem", { name: "Disconnect project" }).click();
  await expect(reports.getByText("Not connected")).toBeVisible();
  await options.click();
  await page.getByRole("menuitem", { name: "Remove saved sign-in for reports.example.test" }).click();
  await page.getByRole("button", { name: "Remove sign-in", exact: true }).click();
  await expect(options).toBeHidden();
});

// Critical risk: a refused credential must be reported where it was entered, with the form ready for another try.
test("tests a new credential itself and keeps the form open when the service refuses it", async ({ page, request }) => {
  const project = await createProject(request);
  const connections = `**/v1/projects/${project.id}/extension-connections`;
  let status: number | null = null;
  await page.route(connections, async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    // The server records the real check. Only the answer of the remote service is simulated.
    for (const connection of body.connections)
      if (connection.lastCheck && status) connection.lastCheck = { ...connection.lastCheck, ok: status < 400, status };
    await route.fulfill({ response, json: body });
  });
  await openExtensions(page, project.id);
  await page.getByTestId("extension-entry").filter({ hasText: "Automation fixture" }).click();
  await page.getByTestId("extension-detail").getByTestId("extension-manage").click();
  await page.getByRole("menuitem", { name: "Configure", exact: true }).click();
  const archive = page.getByRole("group", { name: "Archive", exact: true });
  const form = page.getByRole("form", { name: "Archive", exact: true });
  await archive.getByRole("button", { name: "Connect", exact: true }).click();
  await form.getByLabel("Service URL").fill("https://archive.example.test");
  await form.getByLabel("Credential", { exact: true }).fill("fixture-token");
  await form.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(archive.getByText("couldn’t be reached")).toBeVisible();
  status = 401;
  // The project may still be adopting the extension that setup enabled, which redraws this page and closes its menus.
  await expect(async () => {
    await archive.getByRole("button", { name: "Archive options" }).click({ timeout: 1_000 });
    await page.getByRole("menuitem", { name: "Reconnect" }).click({ timeout: 1_000 });
    await expect(form).toBeVisible({ timeout: 1_000 });
  }).toPass();
  await form.getByLabel("Credential", { exact: true }).fill("wrong-token");
  await form.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(form.getByRole("alert")).toBeVisible();
  await expect(archive.getByText("Needs attention")).toBeVisible();
  status = 200;
  await form.getByLabel("Credential", { exact: true }).fill("right-token");
  await form.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(archive.getByText("Connected", { exact: true })).toBeVisible();
  await expect(form).toBeHidden();
});

// Critical risk: device sign-in must show its code, allow cancelling and end in a removable connection.
test("signs in with a device code and disconnects from the menu", async ({ page, request }) => {
  const project = await createProject(request);
  const attemptId = crypto.randomUUID();
  let status = "disconnected";
  let attempts = 0;
  await page.route(`**/v1/projects/${project.id}/extension-connections/test.automation/device/oauth**`, (route) => {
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
  });
  await openExtensions(page, project.id);
  await page.getByTestId("extension-entry").filter({ hasText: "Automation fixture" }).click();
  const manage = page.getByTestId("extension-detail").getByTestId("extension-manage");
  await manage.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitem", { name: "Configure" })).toHaveAttribute("data-highlighted", "");
  await page.keyboard.press("Enter");
  const device = page.getByRole("group", { name: "Device", exact: true });
  const connect = device.getByRole("button", { name: "Connect", exact: true });
  await connect.click();
  const code = page.getByText("TEST-CODE", { exact: true });
  await expect(code).toBeVisible();
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.getByRole("button", { name: "Copy code" }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe("TEST-CODE");
  await device.getByRole("button", { name: "Cancel sign-in" }).click();
  await expect(code).toBeHidden();
  expect(status).toBe("disconnected");
  await connect.click();
  await device.getByRole("button", { name: "Device options" }).click();
  await page.getByRole("menuitem", { name: "Disconnect", exact: true }).click();
  await expect(connect).toBeEnabled();
  expect(status).toBe("disconnected");
  await page.keyboard.press("Escape");
  await expect(manage).toBeFocused();
});

// Critical risk: people must be able to remove access without running a disabled extension.
test("a disabled extension keeps saved sign-in removal in Settings", async ({ page, request }) => {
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
  const manage = page.getByTestId("extension-detail").getByTestId("extension-manage");
  await manage.click();
  await page.getByRole("menuitem", { name: "Configure", exact: true }).click();
  const archive = page.getByRole("button", { name: "Archive options" });
  await archive.click();
  await expect(page.getByRole("menuitem", { name: "Reconnect" })).toHaveCount(0);
  await page.getByRole("menuitem", { name: "Remove saved sign-in for archive.example.test" }).click();
  await page.getByRole("button", { name: "Remove sign-in", exact: true }).click();
  await expect(archive).toBeHidden();
  await expect(page.getByRole("button", { name: "Connect", exact: true })).toHaveCount(0);
  const list = await request.get(`${base}/extension-connections`);
  expect((await list.json()).savedSignIns).not.toContainEqual(expect.objectContaining({ origin }));
  const disconnected = page.waitForResponse(
    (response) => response.request().method() === "DELETE" && response.url().includes("/test.automation/device/oauth"),
  );
  await page.getByRole("button", { name: "Device options" }).click();
  await page.getByRole("menuitem", { name: "Disconnect", exact: true }).click();
  expect((await disconnected).ok()).toBe(true);
  await expect(page.getByRole("button", { name: "Device options" })).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(manage).toBeFocused();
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

// Critical risk: returning to a detail must not present an unconfirmed cached release after PSX goes offline.
test("rechecks registry dates when reopening installed and available details", async ({ page, request }) => {
  const project = await createProject(request);
  const url = `${apiBase}/v1/projects/${project.id}/extensions`;
  const inventory = await (await request.get(url)).json();
  const installed = inventory.extensions.find(
    (entry: { displayName: string }) => entry.displayName === "Automation fixture",
  );
  const publishedAt = "2026-12-03T10:00:00.000Z";
  const catalog = {
    installName: "alice.notes",
    extensionId: "alice.notes",
    displayName: "Notes fixture",
    publisher: "alice",
    description: "Notes",
    installed: false,
    origin: { kind: "registry", url: "https://registry.example", ref: "psx:https://registry.example", path: "" },
    registry: { url: "https://registry.example", extensionId: "alice.notes" },
  };
  Object.assign(installed, { visibility: "public", version: "1.0.0" });
  inventory.marketplace.push(catalog);
  await page.route(`${url}*`, (route) => route.fulfill({ json: inventory }));
  const metadata = await (await request.get(`${url}/${installed.id}/contributions`)).json();
  await openExtensions(page, project.id);
  for (const [row, name, path, result] of [
    ["extension-entry", installed.displayName, "**/extensions/*/release", { version: installed.version, publishedAt }],
    [
      "marketplace-extension-entry",
      catalog.displayName,
      "**/marketplace/*/contributions",
      {
        ...metadata,
        publishedAt,
        extensions: [
          {
            id: catalog.extensionId,
            name: "notes",
            displayName: catalog.displayName,
            version: "1.1.0",
            sourcePath: "",
          },
        ],
      },
    ],
  ] as const) {
    let offline = false;
    await page.route(path, (route) =>
      route.fulfill(offline ? { status: 503, json: { error: "PSX unavailable" } } : { json: result }),
    );
    const entry = page.getByTestId(row).filter({ hasText: name });
    const back = page.getByRole("button", { name: "Back to Extensions" });
    await entry.click();
    const date = page.getByTestId("extension-released");
    await expect(date).toHaveAttribute("datetime", publishedAt);
    await back.click();
    offline = true;
    const failed = page.waitForResponse((response) => response.status() === 503 && response.url().includes(project.id));
    await entry.click();
    await failed;
    await expect(date).toHaveCount(0);
    await back.click();
  }
});
