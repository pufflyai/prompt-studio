import { type ChildProcess, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import type { Response as BrowserResponse } from "@playwright/test";
import type { WorkbenchExtensionMetadata } from "pstdio-api-contracts";
import { parseExtensionWebviewPath } from "pstdio-api-contracts/extension-host";
import { folderProjectInput } from "../helpers/folder-project";
import { verifyTreeGroups } from "../helpers/tree-groups";
import { browserLaunchOptions } from "../scripts/browser-launch-options";
import { logTestPhase } from "../scripts/log-test-phase";
import { stopPendingTestProcesses } from "../scripts/pending-test-processes";
import {
  type Browser,
  type BrowserType,
  chromium,
  expect,
  firefox,
  type LaunchOptions,
  test,
} from "../scripts/playwright-test";
import { verifyPackagedTerminal } from "./packaged-browser-terminal";
import { PROVISIONED_CHROMIUM } from "./packaged-chromium";
import { verifyPackagedCollectionBreadcrumb } from "./packaged-collection-breadcrumb";
import { verifyPackagedDocumentState } from "./packaged-document-state";
import { packagedFixtureExtensions } from "./packaged-fixture-extensions";
import { buildBinary } from "./packaged-helpers";
import { verifyPackagedNoteHeadings } from "./packaged-note-headings";
import { verifyPackagedOpaqueWebview } from "./packaged-opaque-webview";
import { verifyPackagedPanelMenuTabs } from "./packaged-panel-menu-tabs";
import { verifyPackagedPreviewSelection } from "./packaged-preview-selection";
import { runtimeAuthorization, signInBrowser, startPackagedServe, stopProcess } from "./packaged-serve-helpers";
import { verifyPackagedSessionMenus } from "./packaged-session-menus";
import { verifyPackagedWebviewDisposal } from "./packaged-webview-retention";

test.afterEach(stopPendingTestProcesses);
test.afterAll(stopPendingTestProcesses);

const verifyAssetResponses = async (responses: BrowserResponse[]) => {
  expect(responses.length).toBeGreaterThanOrEqual(3);
  for (const response of responses) {
    if (response.status() !== 307) {
      expect(response.status()).toBe(200);
      continue;
    }
    const from = new URL(response.url());
    const parsed = parseExtensionWebviewPath(from.pathname);
    expect(parsed?.resource).toBe("stylesheet");
    expect(parsed?.rest).toEqual([]);
    const target = new URL(response.headers().location!, from);
    const asset = parseExtensionWebviewPath(target.pathname);
    expect(target.origin === from.origin && asset?.capability === parsed?.capability).toBe(true);
    expect(asset?.scope).toEqual(parsed?.scope);
    expect(asset?.resource).toBe("assets");
    expect(asset?.rest).toHaveLength(1);
    expect(asset?.rest[0]).toMatch(/^[\w.-]+\.css$/);
    const request = response.request();
    const final = responses.find((r) => r.request().redirectedFrom() === request);
    const failure = request.redirectedTo()?.failure()?.errorText ?? request.failure()?.errorText;
    const aborted = failure === "NS_BINDING_ABORTED" || failure === "net::ERR_ABORTED";
    if (final || !aborted) {
      expect(final?.url() === target.href).toBe(true);
      expect(final?.status()).toBe(200);
      expect(final?.headers()["content-type"]).toContain("text/css");
    }

    // The browser can discard the iframe before following the redirect or retaining the CSS body.
    const stylesheet = await fetch(target, { redirect: "error" });
    expect(stylesheet.status).toBe(200);
    expect(stylesheet.headers.get("content-type")).toContain("text/css");
    expect((await stylesheet.arrayBuffer()).byteLength).toBeGreaterThan(0);
  }
};

const REQUIRE_WEBVIEW_BROWSERS = process.env.E2E_REQUIRE_WEBVIEW_BROWSERS === "1";
// Package verification does not install Playwright browsers on every release runner.
// The required CI job opts out of skips through E2E_REQUIRE_WEBVIEW_BROWSERS.
const webviewBrowsers: { launchOptions?: LaunchOptions; name: string; type: BrowserType }[] = [
  { launchOptions: PROVISIONED_CHROMIUM, name: "Chromium", type: chromium },
  {
    launchOptions: { firefoxUserPrefs: { "network.cookie.cookieBehavior": 5 } },
    name: "Firefox",
    type: firefox,
  },
];

const findHostWebview = (metadata: WorkbenchExtensionMetadata) => {
  const hostPage = metadata.pages.find((page) => page.path === "host");
  if (hostPage?.main.kind !== "view") return undefined;
  const ref = hostPage.main.view;
  const view = metadata.views.find((view) => view.localId === ref.id && view.extensionId === ref.extensionId);
  return view?.body.kind === "webview" ? view.body : undefined;
};

test.beforeAll(() => {
  if (!process.env.E2E_PACKAGED_BINARY_PATH) buildBinary();
});

const behaviorFixtures = (behavior: string) => {
  const fixtures: Parameters<typeof packagedFixtureExtensions>[2] = [];
  if (behavior === "commands and settings") fixtures.push("webview", "settings");
  if (behavior === "workspace panels and session tabs") fixtures.push("webview", "mode", "harness");
  if (behavior === "documents, collections and preview") fixtures.push("menu", "harness", "document");
  return fixtures;
};
const verifyPackagedBehavior = async (browserCase: (typeof webviewBrowsers)[number], behavior: string) => {
  const browserAvailable = existsSync(browserCase.type.executablePath());
  const startedAt = Date.now();
  const phase = (name: string) => logTestPhase(`Packaged ${browserCase.name} ${name} (${Date.now() - startedAt}ms)`);
  phase("runtime start");
  const tempRoot = realpathSync(mkdtempSync(join(tmpdir(), "pstdio-packaged-webview-")));
  let child: ChildProcess | null = null;
  let browser: Browser | null = null;

  try {
    expect(browserAvailable).toBe(true);
    const fixtures = behaviorFixtures(behavior);
    const defaultExtensions = await packagedFixtureExtensions(
      tempRoot,
      [
        "pstdio-home",
        "pstdio-session-browser",
        "pstdio-workspaces",
        ...(behavior === "workspace panels and session tabs" ? ["pstdio-terminal", "pstdio-agent-quotas"] : []),
        ...(behavior === "documents, collections and preview" ? ["pstdio-artifacts", "pstdio-notes"] : []),
      ],
      fixtures,
    );
    const started = await startPackagedServe(tempRoot, {
      PSTDIO_DEFAULT_EXTENSIONS: defaultExtensions,
      PSTDIO_EXTENSION_WEBVIEW_BUILDS: "1",
    });
    child = started.child;

    const projectFolder = join(tempRoot, "project");
    mkdirSync(projectFolder);
    if (behavior !== "commands and settings") {
      execFileSync("git", ["init", "-b", "main"], { cwd: projectFolder, stdio: "pipe" });
      execFileSync(
        "git",
        [
          "-c",
          "user.name=Fixture",
          "-c",
          "user.email=fixture@example.test",
          "commit",
          "--allow-empty",
          "-m",
          "Initialize fixture",
        ],
        { cwd: projectFolder, stdio: "pipe" },
      );
    }
    const createRes = await fetch(`${started.baseUrl}/v1/projects`, {
      body: JSON.stringify(folderProjectInput({ name: "packaged-extension-webview" }, projectFolder)),
      headers: { ...runtimeAuthorization(started.descriptor), "content-type": "application/json" },
      method: "POST",
    });
    expect(createRes.status).toBe(201);
    const project = (await createRes.json()) as { id: string };

    let hostWebview: Extract<WorkbenchExtensionMetadata["views"][number]["body"], { kind: "webview" }> | undefined;
    if (behavior === "commands and settings") {
      const deadline = Date.now() + 30_000;
      while (Date.now() < deadline) {
        const metadataRes = await fetch(`${started.baseUrl}/v1/projects/${project.id}/extensions/ui`, {
          headers: runtimeAuthorization(started.descriptor),
        });
        expect(metadataRes.status).toBe(200);
        const metadata = (await metadataRes.json()) as WorkbenchExtensionMetadata;
        hostWebview = findHostWebview(metadata);
        if (hostWebview?.webview.moduleUrl) {
          const moduleRes = await fetch(`${started.baseUrl}${hostWebview.webview.moduleUrl}`, {
            headers: runtimeAuthorization(started.descriptor),
          });
          if (moduleRes.ok) break;
        }
        await sleep(250);
      }
      expect(hostWebview?.webview.moduleUrl).toBeTruthy();
    }
    phase("runtime ready");

    browser = await browserCase.type.launch(
      browserLaunchOptions(browserCase.type, tempRoot, { headless: true, ...browserCase.launchOptions }),
    );
    const context = await browser.newContext();
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    page.setDefaultNavigationTimeout(10_000);
    const extensionAssets: BrowserResponse[] = [];
    const authenticationFailures: string[] = [];
    page.on("response", (response) => {
      const pathname = new URL(response.url()).pathname;
      if (pathname.startsWith("/v1/extensions/")) extensionAssets.push(response);
      if (pathname.startsWith("/v1/") && [401, 403].includes(response.status())) {
        authenticationFailures.push(`${response.status()} ${pathname}`);
      }
    });
    await page.addInitScript(
      ({ projectId }) => {
        localStorage.setItem("onboarding-complete", "true");
        localStorage.setItem("dashboard-wb2:selected-project:global", projectId);
      },
      { projectId: project.id },
    );

    await signInBrowser(page, started.descriptor);
    if (behavior === "commands and settings") {
      await verifyPackagedOpaqueWebview(
        page,
        started.baseUrl,
        project.id,
        hostWebview!.webview.runtimeUrl,
        runtimeAuthorization(started.descriptor),
      );
    }
    if (behavior === "workspace panels and session tabs") {
      phase("terminal start");
      await verifyPackagedTerminal(page, started.baseUrl, project.id, started.descriptor.token);
      phase("terminal checked; session menus start");
      await verifyPackagedSessionMenus(page, started.baseUrl, project.id, runtimeAuthorization(started.descriptor));
      phase("session menus checked; quota popover start");
      const quotaButton = page.locator("footer").getByRole("button", { name: "Agent quotas", exact: true });
      const quotaPopover = page.getByRole("dialog", { name: "Agent quotas", exact: true });
      // Wait for the status widget itself to load so the project has finished registering its extensions.
      await expect(quotaButton.frameLocator('iframe[sandbox~="allow-scripts"]').getByText(/Quotas/)).toBeVisible({
        timeout: 30_000,
      });
      await expect(async () => {
        if (!(await quotaPopover.isVisible())) await quotaButton.click();
        await expect(
          quotaPopover.frameLocator('iframe[sandbox~="allow-scripts"]').getByText("No enabled harnesses report quotas"),
        ).toBeVisible({
          timeout: 10_000,
        });
      }).toPass({ timeout: 45_000 });
    }
    if (behavior === "documents, collections and preview") {
      phase("notes start");
      await verifyPackagedNoteHeadings(page, started.baseUrl, project.id, started.descriptor.token);
      phase("notes checked; preview selection start");
      await verifyPackagedPreviewSelection(page, project.id, started.descriptor);
      phase("preview checked; panel menus start");
      await verifyPackagedPanelMenuTabs(page, started.baseUrl, project.id);
      phase("panel menus checked; collection start");
      await verifyPackagedCollectionBreadcrumb(
        page,
        started.baseUrl,
        project.id,
        projectFolder,
        runtimeAuthorization(started.descriptor),
      );
      phase("collection checked; document state start");
      await verifyPackagedDocumentState(page, started.baseUrl, project.id);
      phase("documents checked; artifact links start");
      writeFileSync(
        join(projectFolder, "report.html"),
        '<title>Report</title><a href="#details">Jump to details</a><div style="height:200vh"></div><h2 id="details">Details</h2>',
      );
      const published = await fetch(
        `${started.baseUrl}/v1/projects/${project.id}/extensions/commands/pstdio.artifacts.command.publish/execute`,
        {
          method: "POST",
          headers: { ...runtimeAuthorization(started.descriptor), "content-type": "application/json" },
          body: JSON.stringify({ params: { file_path: "report.html" }, source: "api" }),
        },
      );
      expect(published.status).toBe(200);
      const { outcome } = await published.json();
      expect(outcome.status, outcome.reason).toBe("success");
      await page.goto(`${started.baseUrl}${outcome.value.url}`);
      const artifact = page
        .frameLocator('iframe[title="Artifacts"]:visible')
        .last()
        .frameLocator('iframe[title^="Preview: "]')
        .frameLocator("iframe");
      await artifact.getByRole("link", { name: "Jump to details" }).click();
      await expect(artifact.locator("#details:target")).toBeInViewport();
      phase("artifact links checked; tree start");
      await page.goto(`${started.baseUrl}/projects/${project.id}/extensions/pstdio.pstdio-workspaces/workspaces`);
      const sidenav = page.locator('[data-workbench-region="sidenav"]');
      await verifyTreeGroups(page, sidenav, sidenav.getByRole("option", { name: "Search", exact: true }));
    }

    if (behavior === "commands and settings") {
      await verifyAssetResponses(extensionAssets);
    }
    expect(authenticationFailures).toEqual([]);
    expect((await page.content()).includes(started.descriptor.token)).toBe(false);
    expect((await page.evaluate(() => document.cookie)).includes(started.descriptor.token)).toBe(false);
    if (behavior === "commands and settings")
      await verifyPackagedWebviewDisposal(page, started.baseUrl, project.id, runtimeAuthorization(started.descriptor));
    phase("checks complete");
  } finally {
    await browser?.close();
    if (child) await stopProcess(child);
    rmSync(tempRoot, { recursive: true, force: true });
  }
};

// The two long Chromium journeys get a measured allowance; the other cases keep the config's 120 s.
// Session tabs makes ~300 browser actions: up to 98 s on GitHub Actions and 148 s on the 8-CPU
// Linux cloud host. Documents took up to 127 s on that host.
const longJourneys = new Set(["workspace panels and session tabs", "documents, collections and preview"]);

test.describe("packaged extension webviews", () => {
  for (const browserCase of webviewBrowsers) {
    const browserAvailable = existsSync(browserCase.type.executablePath());
    const browserTest = browserAvailable || REQUIRE_WEBVIEW_BROWSERS ? test : test.skip;

    const behaviors =
      browserCase.name === "Chromium"
        ? ["commands and settings", "workspace panels and session tabs", "documents, collections and preview"]
        : ["commands and settings"];
    for (const behavior of behaviors) {
      browserTest(`persists ${behavior} through authenticated opaque webviews in ${browserCase.name}`, () => {
        if (longJourneys.has(behavior)) test.setTimeout(240_000);
        return verifyPackagedBehavior(browserCase, behavior);
      });
    }
  }
});
