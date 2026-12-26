import type { ChildProcess } from "node:child_process";
import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { folderProjectInput } from "../helpers/folder-project";
import { stopPendingTestProcesses } from "../scripts/pending-test-processes";
import { test as base, expect } from "../scripts/playwright-test";
import { waitForProcessReady } from "../scripts/process-readiness";
import { fixtureServerReady } from "../scripts/server-readiness";
import { restorePackagedBrowserViewport } from "./packaged-browser-viewport";
import { PACKAGED_DASHBOARD_BROWSER } from "./packaged-chromium";
import {
  type CloudAcceptanceDevice,
  createCloudAcceptanceFixture,
  signInCloudAcceptanceDevice,
} from "./packaged-cloud-acceptance.fixture";
import { buildBinary } from "./packaged-helpers";
import { runtimeAuthorization, signInBrowser, stopProcess } from "./packaged-serve-helpers";
import { packagedAccountCode } from "./packaged-sync-identity.fixture";

interface Resources {
  root: string;
  children: Set<ChildProcess>;
  fixture?: Awaited<ReturnType<typeof createCloudAcceptanceFixture>>;
}
const test = base.extend<{ resources: Resources }>({
  // biome-ignore lint/correctness/noEmptyPattern: Playwright reads fixture dependency patterns.
  resources: async ({}, use, testInfo) => {
    const resources: Resources = {
      root: realpathSync(mkdtempSync(join(tmpdir(), "pstdio-cloud-ui-"))),
      children: new Set(),
    };
    const failures: unknown[] = [];
    try {
      await use(resources);
    } catch (cause) {
      failures.push(cause);
    }
    if (testInfo.status !== testInfo.expectedStatus && resources.fixture) {
      await testInfo.attach("cloud-runtime-diagnostics", {
        body: JSON.stringify(await resources.fixture.diagnostics(), null, 2),
        contentType: "application/json",
      });
    }
    await stopPendingTestProcesses().catch((cause) => failures.push(cause));
    const stopped = await Promise.allSettled([
      ...[...resources.children].map(stopProcess),
      resources.fixture?.peer.close(),
    ]);
    for (const result of stopped) if (result.status === "rejected") failures.push(result.reason);
    try {
      rmSync(resources.root, { recursive: true, force: true });
    } catch (cause) {
      failures.push(cause);
    }
    if (failures.length) throw new AggregateError(failures, "Cloud UI scenario or cleanup failed");
  },
});
test.use({ ignoreHTTPSErrors: true, launchOptions: PACKAGED_DASHBOARD_BROWSER });
test.beforeAll(() => buildBinary());

const toolsReady = async (device: CloudAcceptanceDevice, projectId: string) => {
  const response = await fetch(`${device.host.baseUrl}/v1/projects/${projectId}/workspaces`, {
    headers: runtimeAuthorization(device.host.descriptor),
  });
  const workspaces = (await response.json()).items as Array<{
    is_default: boolean;
    provider_params_json: { toolSetupPending?: unknown; toolSetupError?: string };
  }>;
  const params = workspaces.find((row) => row.is_default)?.provider_params_json;
  return params && !params.toolSetupPending && !params.toolSetupError;
};

// Controlled-peer qualification of the built-in Cloud UI.
test("built-in Cloud settings respect early access and manage devices and project sync without the Cloud extension", async ({
  resources,
  context,
  page,
}) => {
  // Critical: early access gates project sync; making local must preserve both devices' copies.
  const fixture = await createCloudAcceptanceFixture(resources.root, resources.children, {
    usePeerAccountManager: true,
  });
  resources.fixture = fixture;
  await fixture.peer.setEarlyAccess(false);
  const first = await fixture.start("first");
  const project = await first.client.projects.create(folderProjectInput({ name: "Cloud UI acceptance" }, first.folder));
  expect(
    (await first.client.extensions.listProject(project.id)).extensions.some(
      ({ extensionId }) => extensionId === "pstdio.cloud",
    ),
  ).toBe(false);
  await context.addInitScript(() => localStorage.setItem("onboarding-complete", "true"));
  await signInBrowser(page, first.host.descriptor, `/projects/${project.id}/`);
  // The settings dialog hides the footer from the accessibility tree while this test inspects it.
  const status = page.locator('footer [role="button"][aria-label="Cloud sync"]');
  const settings = page.getByRole("dialog", { name: "Cloud settings", exact: true });
  const openSettings = async () => {
    await page.getByRole("option", { name: "Settings", exact: true }).click();
    await page
      .getByRole("region", { name: "Settings navigation" })
      .getByRole("option", { name: "Cloud settings", exact: true })
      .click();
    await expect(settings).toBeVisible();
  };
  const closeSettings = async () => {
    await page.keyboard.press("Escape");
    await expect(settings).toBeHidden();
  };
  await expect(status).toBeHidden();
  await openSettings();
  const signIn = settings.getByRole("button", { name: "Sign in with Google", exact: true });
  const chooseProvider = (provider: "Google" | "Microsoft" | "GitHub") =>
    settings.getByRole("button", { name: `Sign in with ${provider}`, exact: true }).click();
  await expect(signIn).toBeVisible();
  const startSignIn = async (provider: "Google" | "Microsoft" | "GitHub" = "Google") => {
    const viewport = page.viewportSize()!;
    const opened = context.waitForEvent("page");
    const destination = context.waitForEvent(
      "request",
      (request) => new URL(request.url()).pathname === "/v1/native-login",
    );
    await chooseProvider(provider);
    const popup = await opened;
    const login = new URL((await destination).url());
    expect(login.origin).toBe(fixture.peer.origin);
    expect(login.searchParams.get("provider")).toBe(provider.toLowerCase());
    await expect.poll(() => new URL(popup.url()).pathname).toBe("/v1/native-login");
    await popup.close();
    await restorePackagedBrowserViewport(page, viewport);
    const callback = new URL(login.searchParams.get("callback")!);
    callback.searchParams.set("state", login.searchParams.get("state")!);
    callback.searchParams.set("code", "controlled-fixture-login");
    return callback;
  };
  // Actual UI initiation and cancellation share the native request even after the view is reopened.
  const cancelled = await startSignIn("Microsoft");
  await expect(settings.getByRole("button", { name: "Cancel sign-in" })).toBeVisible();
  await settings.getByRole("button", { name: "Cancel sign-in" }).click();
  await expect(signIn).toBeVisible();
  await expect(fetch(cancelled)).rejects.toThrow();
  const cancelledNotice = settings.getByRole("alert").filter({ hasText: "Sign-in did not complete." });
  await expect(cancelledNotice).toBeVisible();
  const cancelledAttempt = (await first.client.account.status()).loginAttempt;
  await fixture.peer.setMicrosoftSignIn(false);
  await chooseProvider("Microsoft");
  const unavailableNotice = settings.getByRole("alert").filter({ hasText: "has not enabled Microsoft sign-in" });
  await expect(unavailableNotice).toBeVisible();
  await expect(cancelledNotice).toBeHidden();
  expect((await first.client.account.status()).loginAttempt).toEqual(cancelledAttempt);
  await fixture.peer.setMicrosoftSignIn(true);
  const callback = await startSignIn("Microsoft");
  const microsoftAccount = "microsoft-owner";
  callback.searchParams.set("code", packagedAccountCode(microsoftAccount));
  await closeSettings();
  await openSettings();
  await expect(settings.getByRole("button", { name: "Cancel sign-in" })).toBeVisible();
  expect((await fetch(callback)).status).toBe(200);
  await expect(status).toBeHidden();
  expect((await first.client.account.status()).login?.accountId).toBe(microsoftAccount);
  await expect(settings.getByText("Cloud sync is coming soon for this account.", { exact: true })).toBeVisible();
  await settings.getByRole("button", { name: "Advanced", exact: true }).click();
  await settings.getByRole("textbox", { name: "Deployment URL" }).fill("https://other.example.test");
  const saveDeployment = settings.getByRole("button", { name: "Save", exact: true });
  await saveDeployment.click();
  const confirmDeployment = settings.getByRole("button", { name: "Sign out and switch deployment", exact: true });
  await expect(confirmDeployment).toBeVisible();
  await saveDeployment.click();
  await expect(confirmDeployment).toBeVisible();
  expect((await first.client.account.status()).login?.accountId).toBe(microsoftAccount);
  await settings.getByRole("button", { name: "Advanced", exact: true }).click();
  // Device ownership is independent of Cloud sync entitlement.
  await settings.getByRole("button", { name: "Your devices", exact: true }).click();
  await expect(settings.getByRole("button", { name: "Rename", exact: true })).toHaveCount(1);
  await expect(settings.getByRole("button", { name: "Sync with Cloud" })).toHaveCount(0);
  await settings.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(status).toBeHidden();
  // Critical: retiring the account popover must keep the independently owned settings surface open.
  await expect(settings).toBeVisible();
  await expect(signIn).toBeVisible();
  const github = await startSignIn("GitHub");
  github.searchParams.set("code", packagedAccountCode("github-owner"));
  expect((await fetch(github)).status).toBe(200);
  expect((await first.client.account.status()).login?.accountId).toBe("github-owner");
  await settings.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(signIn).toBeVisible();
  await fixture.peer.setEarlyAccess(true);
  expect((await fetch(await startSignIn())).status).toBe(200);
  await expect(status).toBeHidden();
  await expect(settings).toBeVisible();
  await settings.getByRole("button", { name: "Sync with Cloud", exact: true }).click();
  await test.step("Finish initial project sync before checking the status badge", async () => {
    await expect
      .poll(async () => (await first.client.account.projectSyncStatus(project.id)).state, {
        intervals: [500],
        timeout: 15_000,
      })
      .toBe("synced");
  });
  await expect(status).toHaveText("Synced");

  const second = await test.step("Start the cold second app and register its default tools", async () => {
    const device = await fixture.start("second");
    await waitForProcessReady(device.host.child, "Second app readiness", async () =>
      fixtureServerReady.test(readFileSync(device.logPath, "utf8")) ? true : undefined,
    );
    return device;
  });
  await signInCloudAcceptanceDevice(second, fixture.peer.origin);
  await expect
    .poll(async () => (await second.client.projects.query()).items.map((item) => item.id))
    .toContain(project.id);
  await second.client.projects.chooseFolder(project.id, { path: second.folder, clone: false });
  await expect.poll(async () => (await second.client.projects.folder(project.id)).path).toBe(second.folder);
  // Choosing a folder no longer waits for tools. Keep the five-second sync assertion on a ready app.
  await expect
    .poll(async () => (await second.client.extensions.listCommands(project.id)).commands.map(({ id }) => id), {
      timeout: 30_000,
    })
    .toContain("pstdio.planner.command.read-tickets");
  await expect.poll(() => toolsReady(second, project.id), { timeout: 30_000 }).toBe(true);
  await test.step("Synchronize the ready second app", async () => {
    await expect
      .poll(async () => (await second.client.account.projectSyncStatus(project.id)).state, { intervals: [100] })
      .toBe("synced");
  });
  // Reopening the device list refreshes account presence.
  await closeSettings();
  await openSettings();
  await settings.getByRole("button", { name: "Your devices", exact: true }).click();
  await expect(settings.getByRole("button", { name: "Rename", exact: true })).toHaveCount(2);
  await settings.getByRole("button", { name: "Rename", exact: true }).first().click();
  await settings.getByRole("textbox", { name: "Device name" }).fill("Cloud UI renamed device");
  await settings.getByRole("button", { name: "Save", exact: true }).click();
  await expect(settings.getByText("Cloud UI renamed device", { exact: true })).toBeVisible();
  expect((await first.client.account.devices()).some((device) => device.name === "Cloud UI renamed device")).toBe(true);
  await settings.getByRole("button", { name: "Make local", exact: true }).click();
  const confirmation = page.getByRole("dialog", { name: `Make ${project.name} local?`, exact: true });
  await expect(confirmation).toBeVisible();
  await expect(confirmation).toContainText(project.name);
  const membershipRoute = `**/v1/account/projects/${project.id}`;
  await page.route(membershipRoute, async (route) => {
    if (route.request().method() !== "DELETE") return route.continue();
    await route.fulfill({ status: 503, json: { error: "Cloud could not make the project local." } });
  });
  await confirmation.getByRole("button", { name: "Make local", exact: true }).click();
  await expect(confirmation.getByRole("alert")).toContainText("Cloud could not make the project local.");
  await page.unroute(membershipRoute);
  await confirmation.getByRole("button", { name: "Make local", exact: true }).click();
  await expect(status).toBeHidden();
  // Retire private project data while preserving the independently owned global settings destination.
  await expect(settings).toBeVisible();
  await expect(settings.getByRole("button", { name: "Sync with Cloud", exact: true })).toBeVisible();
  // Account membership is discovered on refresh; issued access remains valid until renewal.
  // Exercise the public explicit refresh here; native-account tests cover the idle scheduled refresh.
  await second.client.account.retryProjectSync(project.id);
  await expect.poll(async () => (await second.client.account.projectSyncStatus(project.id)).state).toBe("local");
  expect((await first.client.projects.get(project.id))?.id).toBe(project.id);
  expect((await second.client.projects.get(project.id))?.id).toBe(project.id);
  await settings.getByRole("button", { name: "Sync with Cloud", exact: true }).click();
  await expect(status).toHaveText("Synced");
  await closeSettings();
  await status.click();
  const widget = page.getByRole("dialog", { name: "Cloud sync", exact: true });
  await expect(widget.getByText("Cloud UI renamed device", { exact: true })).toBeVisible();
  await expect(widget.getByText("This device", { exact: true })).toBeVisible();
  await context.setOffline(true);
  await expect(status).toHaveText("Offline");
  await expect(widget.getByText("Online devices", { exact: true })).toBeHidden();
  await context.setOffline(false);
  await expect(status).toHaveText("Synced");
  await expect(widget.getByText("Online devices", { exact: true })).toBeVisible();
  await fixture.peer.stop();
  await expect(status).toHaveText("Offline");
  await expect(widget.getByText("Online devices", { exact: true })).toBeHidden();
  await fixture.peer.restart();
  await first.client.account.retryProjectSync(project.id);
  await expect(status).toHaveText("Synced");
});
