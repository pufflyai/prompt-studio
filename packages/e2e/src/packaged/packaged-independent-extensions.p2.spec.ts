import type { ChildProcess } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { folderProjectInput } from "../helpers/folder-project";
import { type Browser, chromium, expect, test } from "../scripts/playwright-test";
import { PROVISIONED_CHROMIUM } from "./packaged-chromium";
import { buildBinary, runPackagedAsync } from "./packaged-helpers";
import { runtimeAuthorization, signInBrowser, startPackagedServe, stopProcess } from "./packaged-serve-helpers";
import { registryNotesEngines, writeRegistryNotes } from "./registry-notes.fixture";
import { startRegistryService } from "./registry-service.fixture";
import { startRegistryWireFixture } from "./registry-wire.fixture";

test.beforeAll(() => {
  if (!process.env.E2E_PACKAGED_BINARY_PATH) buildBinary();
});
test("Extensions lists individual tools before and after a published pack is installed", async () => {
  const root = await mkdtemp(join(tmpdir(), "packaged-pack-ui-"));
  const registry =
    process.env.E2E_PSX_REAL_SERVICE === "1" ? await startRegistryService() : await startRegistryWireFixture();
  let host: Awaited<ReturnType<typeof startPackagedServe>> | undefined;
  let browser: Browser | undefined;
  try {
    const home = join(root, "home");
    const repo = join(root, "project");
    await mkdir(home);
    await mkdir(repo);
    const notes = join(root, "notes");
    await writeRegistryNotes(notes, "1.0.0");
    const pack = join(root, "pack");
    await mkdir(pack);
    const metadata = {
      id: "pstdio.writing",
      version: "1.0.0",
      enginesPstdio: registryNotesEngines,
      displayName: "Writing pack",
      description: "Notes for writing",
      extensionPack: ["pstdio.notes"],
    };
    await writeFile(
      join(pack, "package.json"),
      JSON.stringify({
        publisher: "pstdio",
        name: "writing",
        main: "extension.ts",
        engines: { pstdio: registryNotesEngines },
        ...metadata,
      }),
    );
    await writeFile(join(pack, "extension.ts"), "export default {};");
    for (const [source, info] of [
      [notes, undefined],
      [pack, metadata],
    ] as const) {
      const path = (
        await runPackagedAsync(["extensions", "pack", source, "--out-dir", root], root, { PSTDIO_HOME: home })
      ).trim();
      await registry.publish(path, info);
    }
    host = await startPackagedServe(home, { PSTDIO_EXTENSION_RELEASE_REF: `psx:${registry.origin}` });
    const created = await fetch(`${host.baseUrl}/v1/projects`, {
      method: "POST",
      headers: { ...runtimeAuthorization(host.descriptor), "content-type": "application/json" },
      body: JSON.stringify(folderProjectInput({ name: "Pack installation" }, repo)),
    });
    expect(created.status).toBe(201);
    const project = await created.json();
    browser = await chromium.launch({ headless: true, ...PROVISIONED_CHROMIUM });
    const page = await browser.newPage();
    await signInBrowser(page, host.descriptor);
    await page.goto(`${host.baseUrl}/projects/${project.id}`);
    await page.getByRole("option", { name: "Extensions", exact: true }).click();
    const notesRow = page.getByText("Notes", { exact: true });
    const packLabel = page.getByText("Writing pack", { exact: true });
    await expect(
      page.getByTestId("marketplace-extension-entry").filter({ has: notesRow, visible: true }),
    ).toBeVisible();
    await expect(packLabel).toHaveCount(0);
    const env = { PSTDIO_HOME: home, PSTDIO_API_URL: host.baseUrl, PSTDIO_API_TOKEN: host.descriptor.token };
    await runPackagedAsync(["extensions", "add", "pstdio.writing"], repo, env);
    await page.reload();
    await page.getByRole("option", { name: "Extensions", exact: true }).click();
    await expect(page.getByTestId("extension-entry").filter({ has: notesRow, visible: true })).toBeVisible();
    await expect(packLabel).toHaveCount(0);
    expect(await runPackagedAsync(["pstdio.notes", "version", "--project-id", project.id], repo, env)).toContain(
      "1.0.0",
    );
    await page.screenshot({ path: test.info().outputPath("installed-extension-pack.png") });
  } finally {
    await browser?.close();
    if (host) await stopProcess(host.child);
    await registry.close();
    await rm(root, { recursive: true, force: true });
  }
});
test("Upgrade installs an independently published Notes version while the packaged host stays unchanged", async () => {
  const testInfo = test.info();
  const root = await mkdtemp(join(tmpdir(), "packaged-registry-ui-"));
  const registry =
    process.env.E2E_PSX_REAL_SERVICE === "1" ? await startRegistryService() : await startRegistryWireFixture();
  let child: ChildProcess | undefined;
  let browser: Browser | undefined;
  try {
    const source = join(root, "notes");
    const home = join(root, "host");
    const repo = join(root, "project");
    for (const dir of [home, repo]) await mkdir(dir);
    const publish = async (version: string) => {
      await writeRegistryNotes(source, version);
      const path = (
        await runPackagedAsync(["extensions", "pack", source, "--out-dir", root], root, { PSTDIO_HOME: home })
      ).trim();
      await registry.publish(path);
    };
    const hostVersion = await runPackagedAsync(["--version"], root, { PSTDIO_HOME: home });
    await publish("0.45.1");
    const host = await startPackagedServe(home, { PSTDIO_EXTENSION_RELEASE_REF: `psx:${registry.origin}` });
    child = host.child;
    const response = await fetch(`${host.baseUrl}/v1/projects`, {
      method: "POST",
      headers: { ...runtimeAuthorization(host.descriptor), "content-type": "application/json" },
      body: JSON.stringify(folderProjectInput({ name: "Independent updates" }, repo)),
    });
    expect(response.status).toBe(201);
    const project = (await response.json()) as { id: string };
    const env = { PSTDIO_HOME: home, PSTDIO_API_URL: host.baseUrl, PSTDIO_API_TOKEN: host.descriptor.token };
    await runPackagedAsync(["extensions", "add", "pstdio.notes"], repo, env);
    await publish("0.45.2");
    browser = await chromium.launch({ headless: true, ...PROVISIONED_CHROMIUM });
    const page = await browser.newPage();
    await page.addInitScript(() => localStorage.setItem("onboarding-complete", "true"));
    await signInBrowser(page, host.descriptor);
    await page.goto(`${host.baseUrl}/projects/${project.id}`);
    await page.getByRole("option", { name: "Extensions", exact: true }).click();
    await page
      .getByTestId("extension-entry")
      .filter({ visible: true })
      .filter({ has: page.getByText("Notes", { exact: true }) })
      .click();
    const detail = page.getByTestId("extension-detail").filter({ visible: true });
    await expect(detail).toHaveCount(1);
    await expect(detail.getByTestId("extension-upgrade")).toBeVisible();
    await expect(detail.getByText(/pstdio\.notes.*v0\.45\.1/)).toBeVisible();
    await detail.getByTestId("extension-upgrade").click();
    await expect(detail.getByText(/pstdio\.notes.*v0\.45\.2/)).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("independent-upgrade.png") });
    expect(await runPackagedAsync(["pstdio.notes", "version", "--project-id", project.id], repo, env)).toContain(
      "0.45.2",
    );
    expect(await runPackagedAsync(["--version"], root, { PSTDIO_HOME: home })).toBe(hostVersion);
  } finally {
    await browser?.close();
    if (child) await stopProcess(child);
    await registry.close();
    await rm(root, { recursive: true, force: true });
  }
});
