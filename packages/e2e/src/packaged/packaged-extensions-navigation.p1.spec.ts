import type { ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { recordsExtensionApi } from "pst-api-contracts/extension-host";
import { folderProjectInput } from "../helpers/folder-project";
import { stopPendingTestProcesses } from "../scripts/pending-test-processes";
import { type Browser, chromium, expect, test } from "../scripts/playwright-test";
import { PROVISIONED_CHROMIUM } from "./packaged-chromium";
import { buildBinary, runPackagedAsync } from "./packaged-helpers";
import { runtimeAuthorization, signInBrowser, startPackagedServe, stopProcess } from "./packaged-serve-helpers";

test.afterEach(stopPendingTestProcesses);
test.beforeAll(() => {
  if (!process.env.E2E_PACKAGED_BINARY_PATH) buildBinary();
});

const commands = Array.from({ length: 50 }, (_, index) => ({
  id: `command-${index}`,
  ref: { kind: "command", id: `command-${index}` },
  title: `Example command ${index}`,
  run: "() => null",
}));

const createRepository = (root: string) => {
  const repo = join(root, "repository");
  mkdirSync(join(repo, "tool"), { recursive: true });
  writeFileSync(
    join(repo, "tool/package.json"),
    JSON.stringify({
      name: "tool",
      publisher: "acme",
      displayName: "Example tool 0",
      version: "1.0.0",
      main: "extension.ts",
      engines: { pstdio: `^${recordsExtensionApi.apiVersion}` },
    }),
  );
  writeFileSync(
    join(repo, "tool/extension.ts"),
    `import { writeFileSync } from "node:fs";
    writeFileSync(${JSON.stringify(join(root, "fixture-entry-imported"))}, "");
    export default ${JSON.stringify({ commands }).replaceAll('"() => null"', "() => null")};`,
  );
  return repo;
};

const longId = `acme.${"extension-".repeat(40)}tools`;
const longName = `Example ${"long extension name ".repeat(9)}tools`;
const startPreviewRegistry = async (repo: string, root: string) => {
  const path = await runPackagedAsync(["extensions", "pack", join(repo, "tool"), "--out-dir", root], root, {
    PSTDIO_HOME: root,
  });
  const archive = readFileSync(path.trim());
  const sha256 = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");
  const sourceSha256 = sha256(archive);
  const preview = JSON.stringify({
    schemaVersion: 1,
    extensionId: "acme.tool",
    version: "1.0.0",
    sourceSha256,
    contributions: {
      groups: [
        {
          key: "commands",
          rows: commands.map(({ id, title }) => ({ id: `acme.tool.command.${id}`, title })),
        },
      ],
      shortcuts: [],
    },
  });
  const digest = sha256(preview);
  const requests: string[] = [];
  const server = createServer((request, response) => {
    const path = request.url ?? "";
    requests.push(path);
    if (path.startsWith("/api/catalog?")) {
      response.setHeader("content-type", "application/json");
      response.end(
        JSON.stringify({
          items: Array.from({ length: 40 }, (_, index) => ({
            id: ["acme.tool", longId][index] ?? `acme.tool-${index}`,
            displayName: index === 1 ? longName : `Example tool ${index}`,
            description: "Example extension",
          })),
          nextCursor: null,
        }),
      );
    } else if (path === "/api/acme/tool/versions") {
      response.setHeader("content-type", "application/json");
      response.end(
        JSON.stringify({
          versions: [
            {
              id: "acme.tool",
              version: "1.0.0",
              enginesPstdio: `^${recordsExtensionApi.apiVersion}`,
              sha256: sourceSha256,
              withdrawn: false,
              preview: { schemaVersion: 1, sha256: digest },
            },
          ],
        }),
      );
    } else if (path === `/api/acme/tool/1.0.0/preview/${digest}`) {
      response.setHeader("content-type", "application/json");
      response.end(preview);
    } else if (path === "/api/acme/tool/1.0.0/file") {
      response.end(archive);
    } else {
      response.writeHead(404).end();
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing registry fixture address");
  return {
    origin: `http://127.0.0.1:${address.port}`,
    requests,
    close: async () => {
      const closed = new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
      server.closeAllConnections();
      await closed;
    },
  };
};

const extensionsRuntime = (root: string, registry: string) =>
  startPackagedServe(root, {
    PSTDIO_DEFAULT_EXTENSIONS: "[]",
    PSTDIO_EXTENSION_RELEASE_REF: `psx:${registry}`,
  });

const expectMetadataOnly = (requests: string[], root: string) => {
  expect(requests.some((path) => path.startsWith("/api/acme/tool/1.0.0/preview/"))).toBe(true);
  expect(requests.some((path) => path.endsWith("/file"))).toBe(false);
  expect(existsSync(join(root, "fixture-entry-imported"))).toBe(false);
};

// Route identity and fixed controls must survive browsing long extension lists and contribution details.
test("the Extensions dialog keeps headers reachable and preserves the project URL", async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "packaged-extension-pages-")));
  let child: ChildProcess | undefined;
  let browser: Browser | undefined;
  let registry: Awaited<ReturnType<typeof startPreviewRegistry>> | undefined;
  try {
    const repo = createRepository(root);
    registry = await startPreviewRegistry(repo, root);
    const runtime = await extensionsRuntime(root, registry.origin);
    child = runtime.child;
    mkdirSync(join(root, "project"));
    const created = await fetch(`${runtime.baseUrl}/v1/projects`, {
      method: "POST",
      headers: { ...runtimeAuthorization(runtime.descriptor), "content-type": "application/json" },
      body: JSON.stringify(folderProjectInput({ name: "Extension dialog" }, join(root, "project"))),
    });
    expect(created.status).toBe(201);
    const project = (await created.json()) as { id: string };
    browser = await chromium.launch({ headless: true, ...PROVISIONED_CHROMIUM });
    const page = await browser.newPage({ viewport: { width: 1100, height: 650 } });
    await page.addInitScript(() => localStorage.setItem("onboarding-complete", "true"));
    await signInBrowser(page, runtime.descriptor);
    await page.goto(`${runtime.baseUrl}/projects/${project.id}`);
    await page.getByRole("option", { name: "Extensions", exact: true }).click();
    const projectUrl = page.url();
    const parent = page.getByRole("button", { name: "Back to Extensions", exact: true });
    const availableDetail = page.getByTestId("available-extension-detail").filter({ visible: true });
    const search = page.getByTestId("extensions-search");
    await expect(search).toBeVisible();
    await search.click({ trial: true });
    const headerTop = (await search.boundingBox())!.y;
    const listScroll = page
      .getByTestId("extensions-panel")
      .getByTestId("page-body-scroll")
      .locator("[data-part=viewport]");
    await expect(listScroll).toBeVisible();
    // The viewport can mount before the asynchronous registry rows arrive.
    await expect.poll(() => listScroll.evaluate((node) => node.scrollHeight > node.clientHeight)).toBe(true);
    await listScroll.evaluate((node) => {
      node.scrollTop = node.scrollHeight;
    });
    await expect.poll(() => listScroll.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
    await expect.poll(async () => (await search.boundingBox())!.y).toBe(headerTop);
    await listScroll.evaluate((node) => {
      node.scrollTop = 0;
    });
    await search.fill(longId);
    const longRow = page
      .getByTestId("marketplace-extension-entry")
      .filter({ has: page.getByText(longName, { exact: true }) });
    await expect(longRow).toBeVisible();
    // A visible row must not clip its primary action when an ID exceeds the available width.
    const rowAction = longRow.getByTestId("marketplace-extension-install");
    expect(
      await rowAction.evaluate((node) => {
        const action = node.getBoundingClientRect();
        const row = node.closest('[data-testid="marketplace-extension-entry"]')!.getBoundingClientRect();
        return action.right <= row.right && action.left >= row.left;
      }),
    ).toBe(true);
    const rowIdentity = (await longRow.getByText(longName, { exact: true }).boundingBox())!;
    const actionBounds = (await rowAction.boundingBox())!;
    // The row may wrap in a narrow pane. The identity still must not cover the action.
    expect(
      rowIdentity.x + rowIdentity.width <= actionBounds.x || rowIdentity.y + rowIdentity.height <= actionBounds.y,
    ).toBe(true);
    await longRow.click();
    const longDetail = availableDetail;
    await expect(longDetail.getByText(longId, { exact: true })).toBeVisible();
    await expect(longDetail.getByText(/Contribution preview is unavailable/)).toBeVisible();
    const detailIdentity = (await longDetail.getByText(longId, { exact: true }).boundingBox())!;
    const installBounds = (await longDetail.getByTestId("available-extension-install").boundingBox())!;
    expect(detailIdentity.y).toBeGreaterThanOrEqual(installBounds.y + installBounds.height);
    expect(detailIdentity.width).toBeLessThanOrEqual((await longDetail.boundingBox())!.width);
    expect(await longDetail.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    await parent.click();
    await expect(page).toHaveURL(projectUrl);
    await search.fill("");
    const row = page
      .getByTestId("marketplace-extension-entry")
      .filter({ has: page.getByText("Example tool 0", { exact: true }) });
    await expect(row).toBeVisible();
    await row.click();
    await expect(page).toHaveURL(projectUrl);
    await expect(availableDetail).toBeVisible();
    await availableDetail.getByRole("button", { name: /^Commands/ }).click();
    await expect(availableDetail.getByText("Example command 49", { exact: true })).toBeVisible();
    const title = availableDetail.getByText("Example tool 0", { exact: true });
    const detailTop = (await title.boundingBox())!.y;
    const availableAction = availableDetail.getByTestId("available-extension-install");
    const availableActionTop = (await availableAction.boundingBox())!.y;
    const detailScroll = availableDetail.getByTestId("page-body-scroll").locator("[data-part=viewport]");
    await expect(detailScroll).toBeVisible();
    expect(await detailScroll.evaluate((node) => node.scrollHeight > node.clientHeight)).toBe(true);
    await detailScroll.evaluate((node) => {
      node.scrollTop = node.scrollHeight;
    });
    await expect.poll(() => detailScroll.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
    await expect.poll(async () => (await title.boundingBox())!.y).toBe(detailTop);
    await expect.poll(async () => (await availableAction.boundingBox())!.y).toBe(availableActionTop);
    await parent.click();
    await expect(row).toBeFocused();
    await expect(page).toHaveURL(projectUrl);
    await row.click();
    expectMetadataOnly(registry.requests, root);
    await availableDetail.getByTestId("available-extension-install").click();
    const installedDetail = page.getByTestId("extension-detail").filter({ visible: true });
    await expect(installedDetail).toBeVisible();
    expect(registry.requests).toContain("/api/acme/tool/1.0.0/file");
    expect(existsSync(join(root, "fixture-entry-imported"))).toBe(true);
    await parent.click();
    await expect(page).toHaveURL(projectUrl);
    const installed = page
      .getByTestId("extension-entry")
      .filter({ visible: true })
      .filter({ has: page.getByText("Example tool 0", { exact: true }) });
    await expect(installed).toBeVisible();
    await installed.getByText("Example tool 0", { exact: true }).click();
    await expect(installedDetail).toBeVisible();
    await expect(page).toHaveURL(projectUrl);
    await installedDetail.getByRole("button", { name: /^Commands/ }).click();
    await expect(installedDetail.getByText("Example command 49", { exact: true })).toBeVisible();
    const installedTitle = installedDetail.getByText("Example tool 0", { exact: true });
    const installedTop = (await installedTitle.boundingBox())!.y;
    const installedAction = installedDetail.getByTestId("extension-manage");
    const installedActionTop = (await installedAction.boundingBox())!.y;
    const installedScroll = installedDetail.getByTestId("page-body-scroll").locator("[data-part=viewport]");
    await expect.poll(() => installedScroll.evaluate((node) => node.scrollHeight > node.clientHeight)).toBe(true);
    await installedScroll.evaluate((node) => {
      node.scrollTop = node.scrollHeight;
    });
    await expect.poll(() => installedScroll.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
    await expect.poll(async () => (await installedTitle.boundingBox())!.y).toBe(installedTop);
    await expect.poll(async () => (await installedAction.boundingBox())!.y).toBe(installedActionTop);
    await parent.click();
    await expect(installed).toBeFocused();
    const toggle = installed.getByRole("checkbox");
    await expect(toggle).toBeChecked();
    await toggle.focus();
    await page.keyboard.press("Space");
    await expect(page).toHaveURL(projectUrl);
    await expect(toggle).not.toBeChecked();
    await installed.focus();
    await page.keyboard.press("Enter");
    await expect(installedDetail).toBeVisible();
    await expect(page).toHaveURL(projectUrl);
  } finally {
    await browser?.close();
    if (child) await stopProcess(child);
    await registry?.close();
    rmSync(root, { force: true, recursive: true });
  }
});
