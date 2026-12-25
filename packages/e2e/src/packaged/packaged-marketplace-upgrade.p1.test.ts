import { beforeAll, expect, test } from "bun:test";
import type { ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium, expect as expectPage } from "@playwright/test";
import type { ListProjectExtensionsResponse } from "pst-api-contracts";
import { recordsExtensionApi } from "pst-api-contracts/extension-host";
import { packExtension } from "pst-extensions/distribution";
import { extensionSourceGit as runGit } from "pst-scripts/testing";
import { folderProjectInput } from "../helpers/folder-project";
import { logTestPhase } from "../scripts/log-test-phase";
import { PACKAGED_DASHBOARD_BROWSER } from "./packaged-chromium";
import { buildBinary, runPackagedAsync } from "./packaged-helpers";
import {
  initializePackagedHome,
  runtimeAuthorization,
  signInBrowser,
  startPackagedServe,
  stopProcess,
} from "./packaged-serve-helpers";
import { startRegistryWireFixture } from "./registry-wire.fixture";

beforeAll(() => {
  if (!process.env.E2E_PACKAGED_BINARY_PATH) buildBinary();
});

const publish = async (registry: Awaited<ReturnType<typeof startRegistryWireFixture>>, root: string, path: string) => {
  const packed = await packExtension(path);
  const file = join(root, packed.filename);
  writeFileSync(file, packed.bytes);
  await registry.publish(file, packed.manifest);
};

const REQUIRE_BROWSER = process.env.E2E_REQUIRE_WEBVIEW_BROWSERS === "1";
const browserAvailable = existsSync(chromium.executablePath());
const browserTest = browserAvailable || REQUIRE_BROWSER ? test : test.skip;
const localExampleSource = resolve(import.meta.dirname, "../../../../infra/local/extensions/local-example");
const localExampleVersion = JSON.parse(readFileSync(join(localExampleSource, "package.json"), "utf8")) as {
  version: string;
};
const writeExtension = (
  root: string,
  fixture: { displayName: string; enginesPstdio: string; name: string; version: string },
) => {
  mkdirSync(root, { recursive: true });
  writeFileSync(
    join(root, "package.json"),
    `${JSON.stringify(
      {
        name: fixture.name,
        version: fixture.version,
        displayName: fixture.displayName,
        description: `${fixture.displayName} marketplace fixture.`,
        publisher: "pstdio",
        main: "./extension.ts",
        engines: { pstdio: fixture.enginesPstdio },
        private: true,
        type: "module",
      },
      null,
      2,
    )}\n`,
  );
  writeFileSync(join(root, "extension.ts"), "export default {};\n");
};

const writePlanner = (repo: string, version: string, enginesPstdio: string) => {
  writeExtension(join(repo, "extensions", "pstdio-planner"), {
    displayName: "Project Planner",
    enginesPstdio,
    name: "planner",
    version,
  });
};

// A local copy without release provenance must stay untouched.
const seedAdoptedSkills = (tempRoot: string) => {
  writeExtension(join(tempRoot, "extensions", "pstdio-skills"), {
    displayName: "Prompt Studio Skills",
    enginesPstdio: "^1.0.0",
    name: "pstdio-skills",
    version: "0.3.0",
  });
};

const createProjectRepository = (root: string) => {
  const repo = join(root, "project-repo");
  mkdirSync(repo, { recursive: true });
  runGit(repo, ["init"]);
  runGit(repo, ["config", "user.email", "e2e@prompt.studio"]);
  runGit(repo, ["config", "user.name", "Prompt Studio E2E"]);
  writeFileSync(join(repo, "README.md"), "# Marketplace upgrade project\n");
  runGit(repo, ["add", "."]);
  runGit(repo, ["commit", "-m", "seed project"]);
  return repo;
};

test("upgrades UI Canvas with its standalone webview dependencies", async () => {
  const root = mkdtempSync(join(tmpdir(), "pstdio-canvas-upgrade-"));
  let child: ChildProcess | undefined;
  const registry = await startRegistryWireFixture();
  try {
    const repository = join(root, "sources");
    const canvasPath = "extensions/canvas";
    const target = join(repository, canvasPath);
    const previousVersion = "0.0.0";
    writeExtension(target, {
      displayName: "UI Canvas",
      enginesPstdio: `^${recordsExtensionApi.apiVersion}`,
      name: "canvas",
      version: previousVersion,
    });
    await publish(registry, root, target);
    const source = resolve(import.meta.dirname, "../../../..", canvasPath);
    const manifest = JSON.parse(readFileSync(join(source, "package.json"), "utf8")) as {
      files: string[];
      version: string;
    };
    const runtime = await startPackagedServe(root, {
      PSTDIO_EXTENSION_RELEASE_REF: `psx:${registry.origin}`,
      PSTDIO_DEFAULT_EXTENSIONS: JSON.stringify([{ source: "pstdio.canvas", installName: "canvas" }]),
    });
    child = runtime.child;
    const headers = runtimeAuthorization(runtime.descriptor);
    const projectPath = createProjectRepository(root);
    const created = await fetch(`${runtime.baseUrl}/v1/projects`, {
      method: "POST",
      headers: { ...headers, "content-type": "application/json" },
      body: JSON.stringify(folderProjectInput({ name: "Canvas Upgrade" }, projectPath)),
    });
    expect(created.status).toBe(201);
    const { id } = (await created.json()) as { id: string };
    const listCanvas = async () => {
      const response = await fetch(`${runtime.baseUrl}/v1/projects/${id}/extensions`, { headers });
      expect(response.status).toBe(200);
      const { extensions } = (await response.json()) as ListProjectExtensionsResponse;
      return extensions.find((extension) => extension.installName === "canvas");
    };
    await publish(registry, root, source);
    const previous = await listCanvas();
    expect(previous).toMatchObject({ version: previousVersion, canUpgrade: true });

    const output = await runPackagedAsync(["extensions", "update", "canvas", "--project-id", id], projectPath, {
      PSTDIO_HOME: runtime.home,
      PSTDIO_API_URL: runtime.baseUrl,
      PSTDIO_API_TOKEN: runtime.descriptor.token,
    });
    expect(output).toContain(`Updated canvas to ${manifest.version}.`);
    // The host only activates a replacement after building all of its managed webviews.
    expect(await listCanvas()).toMatchObject({
      id: previous!.id,
      version: manifest.version,
      enabled: true,
      status: "loaded",
      canUpgrade: false,
    });
  } finally {
    if (child) await stopProcess(child);
    await registry.close();
    rmSync(root, { recursive: true, force: true });
  }
});

browserTest("updates a PSX release and reinstalls it from Marketplace while preserving local sources", async () => {
  const startedAt = Date.now();
  const phase = (name: string) => logTestPhase(`Marketplace upgrade: ${name} (+${Date.now() - startedAt}ms)`);
  expect(browserAvailable).toBe(true);
  const tempRoot = mkdtempSync(join(tmpdir(), "pstdio-marketplace-upgrade-"));
  const registry = await startRegistryWireFixture();
  const projectRepository = createProjectRepository(tempRoot);
  seedAdoptedSkills(await initializePackagedHome(tempRoot));
  let child: ChildProcess | null = null;
  let browser: Awaited<ReturnType<typeof chromium.launch>> | null = null;

  try {
    const planner = join(tempRoot, "sources", "extensions", "pstdio-planner");
    writePlanner(join(tempRoot, "sources"), "0.10.0", `^${recordsExtensionApi.apiVersion}`);
    await publish(registry, tempRoot, planner);
    const [runtime, launched] = await Promise.allSettled([
      startPackagedServe(tempRoot, {
        PSTDIO_EXTENSION_RELEASE_REF: `psx:${registry.origin}`,
        PSTDIO_DEFAULT_EXTENSIONS: JSON.stringify([
          { source: localExampleSource, installName: "local-example", skipInstall: true },
          { source: "pstdio.planner", installName: "planner" },
        ]),
      }),
      chromium.launch(PACKAGED_DASHBOARD_BROWSER),
    ]);
    if (runtime.status === "fulfilled") child = runtime.value.child;
    if (launched.status === "fulfilled") browser = launched.value;
    if (runtime.status === "rejected" || launched.status === "rejected")
      throw new AggregateError(
        [runtime, launched].flatMap((result) => (result.status === "rejected" ? [result.reason] : [])),
        "Could not start Marketplace runtime and browser",
      );
    const started = runtime.value;
    phase("runtime and cold browser ready");

    const createResponse = await fetch(`${started.baseUrl}/v1/projects`, {
      body: JSON.stringify(folderProjectInput({ name: "Marketplace Upgrade" }, projectRepository)),
      headers: { ...runtimeAuthorization(started.descriptor), "content-type": "application/json" },
      method: "POST",
    });
    expect(createResponse.status).toBe(201);
    const project = (await createResponse.json()) as {
      extension_warnings?: Array<{ extension: string; message: string }>;
      id: string;
    };
    expect(project.extension_warnings).toBeUndefined();

    writePlanner(join(tempRoot, "sources"), "0.11.0", `^${recordsExtensionApi.apiVersion}`);
    await publish(registry, tempRoot, planner);
    const extensionsResponse = await fetch(`${started.baseUrl}/v1/projects/${project.id}/extensions`, {
      headers: runtimeAuthorization(started.descriptor),
    });
    expect(extensionsResponse.status).toBe(200);
    const extensions = (await extensionsResponse.json()) as {
      extensions: Array<{
        canUpgrade: boolean;
        installName: string;
        scope: "global" | "repo";
        status: string;
        version: string | null;
      }>;
    };
    expect(extensions.extensions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ installName: "planner", version: "0.10.0" }),
        expect.objectContaining({
          canUpgrade: false,
          installName: "skills",
          scope: "global",
          status: "error",
          version: "0.3.0",
        }),
        expect.objectContaining({
          canUpgrade: false,
          installName: "local-example",
          scope: "repo",
          status: "loaded",
          version: localExampleVersion.version,
        }),
      ]),
    );

    phase("project and installed extensions ready");
    const page = await launched.value.newPage();
    await page.addInitScript((projectId: string) => {
      localStorage.setItem("onboarding-complete", "true");
      localStorage.setItem("dashboard-wb2:selected-project:global", projectId);
      localStorage.setItem(
        `pstdio-project-settings/projects/${projectId}/values`,
        JSON.stringify({ state: { sessionModalState: "closed" }, version: 0 }),
      );
    }, project.id);
    await signInBrowser(page, started.descriptor, `/projects/${project.id}`);
    phase("browser signed in at project home");
    await page.getByRole("option", { name: "Extensions", exact: true }).click();

    phase("Extensions list open");
    const detail = page.getByTestId("extension-detail").filter({ visible: true });
    const list = page.getByTestId("extensions-panel").filter({ visible: true });
    const installedRow = list.getByTestId("extension-entry").filter({ hasText: "Project Planner" });
    await installedRow.waitFor();
    await installedRow.click();
    await detail.getByTestId("extension-upgrade").waitFor();
    await expectPage(detail.getByTestId("extension-incompatible-upgrade")).toHaveCount(0);
    await expectPage(detail).toContainText("v0.10.0");

    const updateResponse = page.waitForResponse(
      (response) => response.url().endsWith("/upgrade") && response.request().method() === "POST",
    );
    await detail.getByTestId("extension-upgrade").click();
    expect((await updateResponse).status()).toBe(200);
    phase("planner upgrade response");
    await expectPage(detail).toContainText("v0.11.0");
    await expectPage(detail.getByTestId("extension-detail-health")).toHaveCount(0);
    await expectPage(detail.getByTestId("extension-upgrade")).toHaveCount(0);

    // Recovery must leave the breadcrumb return path available to pointer users.
    const extensionsBreadcrumb = page
      .getByRole("navigation", { name: "breadcrumb" })
      .getByRole("button", { name: "Extensions", exact: true });
    await extensionsBreadcrumb.click({ timeout: 5_000 });
    phase("planner recovered and breadcrumb returned");
    const adoptedRow = list.getByTestId("extension-entry").filter({ hasText: "Prompt Studio Skills" });
    await adoptedRow.waitFor();
    await adoptedRow.click();
    await expectPage(detail).toContainText("v0.3.0");
    await expectPage(detail.getByTestId("extension-detail-health")).toHaveCount(1);
    await expectPage(detail.getByTestId("extension-upgrade")).toHaveCount(0);
    await extensionsBreadcrumb.click({ timeout: 5_000 });
    const localRow = list.getByTestId("extension-entry").filter({ hasText: "Local Example" });
    await localRow.waitFor();
    await localRow.click();
    await expectPage(detail).toContainText(`v${localExampleVersion.version}`);
    await expectPage(detail.getByTestId("extension-detail-health")).toHaveCount(0);
    await expectPage(detail.getByTestId("extension-reload")).toHaveCount(0);
    await expectPage(detail.getByTestId("extension-upgrade")).toHaveCount(0);
    await expectPage(detail.getByTestId("extension-incompatible-upgrade")).toHaveCount(0);

    await extensionsBreadcrumb.click({ timeout: 5_000 });
    await installedRow.click();
    phase("local source verified; planner selected for reinstall");

    await detail.getByTestId("extension-delete").click();
    const dialog = page.getByRole("dialog").last();
    await dialog.getByRole("button", { name: "Delete", exact: true }).click();
    const marketplaceRow = page
      .getByTestId("marketplace-extension-entry")
      .filter({ visible: true })
      .filter({ has: page.getByText("PSX · pstdio.planner", { exact: true }) });
    await expectPage(marketplaceRow).toBeVisible();
    phase("planner uninstalled");

    const reinstallResponse = page.waitForResponse(
      (response) => response.url().endsWith("/extensions/install") && response.status() === 201,
    );
    await marketplaceRow.getByTestId("marketplace-extension-install").click();
    await reinstallResponse;
    await list.getByTestId("extension-entry").filter({ hasText: "Project Planner" }).waitFor();
    phase("planner reinstalled");
  } finally {
    await browser?.close();
    if (child) await stopProcess(child);
    await registry.close();
    rmSync(tempRoot, { recursive: true, force: true });
    phase("cleanup complete");
  }
});
