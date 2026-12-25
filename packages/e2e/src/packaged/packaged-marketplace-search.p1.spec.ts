import type { ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { folderProjectInput } from "../helpers/folder-project";
import { stopPendingTestProcesses } from "../scripts/pending-test-processes";
import { type Browser, chromium, expect, test } from "../scripts/playwright-test";
import { PROVISIONED_CHROMIUM } from "./packaged-chromium";
import { buildBinary } from "./packaged-helpers";
import { runtimeAuthorization, signInBrowser, startPackagedServe, stopProcess } from "./packaged-serve-helpers";

test.afterEach(stopPendingTestProcesses);
test.afterAll(stopPendingTestProcesses);
test.beforeAll(() => {
  if (!process.env.E2E_PACKAGED_BINARY_PATH) buildBinary();
});

import { createServer } from "node:http";

test("packaged marketplace search finds an extension by its full ID", async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "pstdio-packaged-marketplace-search-")));
  let child: ChildProcess | undefined;
  let browser: Browser | undefined;
  const registry = createServer((_req, res) => {
    res.setHeader("content-type", "application/json");
    res.end(
      JSON.stringify({
        items: [{ id: "acme.roadmap", displayName: "Planning tools", description: "Organize your tasks" }],
        nextCursor: null,
      }),
    );
  });
  await new Promise<void>((resolve) => registry.listen(0, "127.0.0.1", resolve));
  try {
    const address = registry.address();
    if (!address || typeof address === "string") throw new Error("Missing registry fixture address");
    const started = await startPackagedServe(root, {
      PSTDIO_DEFAULT_EXTENSIONS: "[]",
      PSTDIO_EXTENSION_RELEASE_REF: `psx:http://127.0.0.1:${address.port}`,
    });
    child = started.child;
    const folder = join(root, "project");
    mkdirSync(folder);
    const response = await fetch(`${started.baseUrl}/v1/projects`, {
      method: "POST",
      headers: { ...runtimeAuthorization(started.descriptor), "content-type": "application/json" },
      body: JSON.stringify(folderProjectInput({ name: "Marketplace search" }, folder)),
    });
    expect(response.status).toBe(201);
    const project = (await response.json()) as { id: string };
    browser = await chromium.launch({ headless: true, ...PROVISIONED_CHROMIUM });
    const page = await browser.newPage();
    await page.addInitScript(() => localStorage.setItem("onboarding-complete", "true"));
    await signInBrowser(page, started.descriptor);
    await page.goto(`${started.baseUrl}/projects/${project.id}`);
    await page.getByRole("option", { name: "Extensions", exact: true }).click();
    const row = page.getByTestId("marketplace-extension-entry").filter({
      has: page.getByText("Planning tools", { exact: true }),
    });
    await expect(row).toBeVisible();
    const search = page.getByTestId("extensions-search");
    await search.fill(" ACME.ROADMAP ");
    await expect(row).toBeVisible();
    await search.fill("planning tools");
    await expect(row).toBeVisible();
  } finally {
    await browser?.close();
    if (child) await stopProcess(child);
    registry.close();
    registry.closeAllConnections();
    rmSync(root, { force: true, recursive: true });
  }
});
