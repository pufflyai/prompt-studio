import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, type Locator, test } from "@playwright/test";
import { EXTENSION_API_VERSION } from "pst-api-contracts/extension-kernel";
import { folderProjectInput } from "../helpers/folder-project";
import { uiOrigin } from "../ui-server";

const repoRoot = resolve(import.meta.dirname, "../../../..");
let cleanup: { sourcePath: string; projectId?: string } | undefined;

test.afterEach(async ({ request }) => {
  const owned = cleanup;
  cleanup = undefined;
  if (!owned) return;
  try {
    if (owned.projectId) expect((await request.delete(`${uiOrigin}/v1/projects/${owned.projectId}`)).ok()).toBe(true);
  } finally {
    rmSync(owned.sourcePath, { force: true, recursive: true });
  }
});

// Risk: a composed view loses a control, or a popover opens without its title and actions.
test("a composed view shows its toolbar, page button, panel, resource action and popover header", async ({
  page,
  request,
}, testInfo) => {
  const parent = join(repoRoot, "__test-tmp__");
  mkdirSync(parent, { recursive: true });
  const sourcePath = mkdtempSync(join(parent, "composed-views-"));
  cleanup = { sourcePath };
  execFileSync("bun", [
    "build",
    join(import.meta.dirname, "../fixtures/composed-views/extension.tsx"),
    "--target=bun",
    "--outfile",
    join(sourcePath, "extension.ts"),
  ]);
  writeFileSync(
    join(sourcePath, "package.json"),
    JSON.stringify({
      name: "composed-views",
      publisher: "e2e",
      version: "0.1.0",
      main: "extension.ts",
      type: "module",
      engines: { pstdio: `^${EXTENSION_API_VERSION}` },
    }),
  );
  const projectPath = join(sourcePath, "project");
  mkdirSync(projectPath);
  const project = await request.post(`${uiOrigin}/v1/projects`, {
    data: folderProjectInput({ name: "Composed views" }, projectPath),
  });
  expect(project.ok(), await project.text()).toBe(true);
  const projectId = (await project.json()).id as string;
  cleanup.projectId = projectId;
  const enabled = await request.post(
    `${uiOrigin}/v1/projects/${projectId}/extensions/installed/composed-views/enable`,
    {
      data: {
        displayName: "Composed views",
        extensionId: "e2e.composed-views",
        manifest: { id: "e2e.composed-views", name: "composed-views" },
        name: "composed-views",
        sourceHash: "composed-views",
        sourceKind: "local_path",
        sourcePath,
        sourceRef: null,
        version: "0.1.0",
      },
    },
  );
  expect(enabled.ok(), await enabled.text()).toBe(true);
  await page.addInitScript((id) => {
    localStorage.setItem("onboarding-complete", "true");
    localStorage.setItem("dashboard-wb2:selected-project:global", id);
  }, projectId);

  const ran = (command: string) =>
    page.waitForResponse((response) =>
      new URL(response.url()).pathname.endsWith(`/e2e.composed-views.command.${command}/execute`),
    );
  await page.goto(`/projects/${projectId}/extensions/e2e.composed-views/parcels`);
  const row = page.getByText("Blue parcel", { exact: true });
  await expect(row).toBeVisible();
  const added = ran("add");
  await page.getByRole("button", { name: "Add parcel", exact: true }).click();
  expect((await added).ok()).toBe(true);
  // Buttons beside the board belong with the page's buttons, although the view declares them after the board.
  const track = page.getByRole("button", { name: "Track parcels", exact: true });
  const routes = page.getByRole("button", { name: /Routes/ });
  const top = async (item: Locator) => (await item.boundingBox())?.y ?? Number.POSITIVE_INFINITY;
  expect(Math.max(await top(track), await top(routes))).toBeLessThan(await top(row));
  const tracked = ran("track");
  await track.click();
  expect((await tracked).ok()).toBe(true);
  await routes.click();
  await expect(page.getByText("North route", { exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("page.png") });

  await row.click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: "Unstamp parcel" })).toHaveCount(0);
  const stamped = ran("stamp");
  await page.getByRole("menuitem", { name: "Stamp parcel" }).click();
  expect((await (await stamped).json()).outcome).toMatchObject({ status: "success", value: "one" });

  await page.getByRole("button", { name: "Parcels today" }).click();
  const popover = page.getByRole("dialog", { name: "Recent parcels" });
  await expect(popover.getByRole("heading", { name: "Recent parcels" })).toBeVisible();
  await expect(popover.getByText("Red parcel", { exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("popover.png") });
  const sent = ran("add");
  await popover.getByRole("button", { name: "Send a parcel", exact: true }).click();
  expect((await sent).ok()).toBe(true);
});
