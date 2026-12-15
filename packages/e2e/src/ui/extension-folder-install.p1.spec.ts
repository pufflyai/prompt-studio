import { mkdtempSync, renameSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type APIRequestContext, expect, type Page, test } from "@playwright/test";
import { EXTENSION_API_VERSION } from "pstdio-api-contracts/extension-kernel";
import { folderProjectInput } from "../helpers/folder-project";
import { uiOrigin } from "../ui-server";

const openExtensions = async (page: Page, request: APIRequestContext) => {
  const created = await request.post(`${uiOrigin}/v1/projects`, {
    data: folderProjectInput({ name: "Extension install retry" }),
  });
  expect(created.ok()).toBe(true);
  const { id } = await created.json();
  await page.addInitScript((projectId: string) => {
    localStorage.setItem("onboarding-complete", "true");
    localStorage.setItem("dashboard-wb2:selected-project:global", projectId);
    localStorage.setItem(
      `pstdio-project-settings/projects/${projectId}/values`,
      JSON.stringify({ state: { sessionModalState: "closed" }, version: 0 }),
    );
  }, id);
  await page.goto(`/projects/${id}`);
  await page.getByRole("option", { name: "Extensions", exact: true }).click();
  return id;
};
// Chromium rejects stale disk-backed File objects after a failed upload's source is edited.
test("requires a fresh review before retrying a corrected folder upload", async ({ page, request }) => {
  const id = await openExtensions(page, request);
  const dropZone = page.getByTestId("extension-folder-drop-zone");
  await dropZone.scrollIntoViewIfNeeded();
  const bounds = await dropZone.boundingBox();
  if (!bounds) throw new Error("Extension folder drop zone is not visible");
  const folder = mkdtempSync(join(process.env.E2E_HOME!, "folder-retry-"));
  try {
    const manifest = {
      name: "folder-install-retry",
      publisher: "test",
      version: "1.0.0",
      main: "./extension.ts",
      displayName: "Corrected folder retry",
      engines: { pstdio: `^${EXTENSION_API_VERSION}` },
    };
    const packagePath = join(folder, "package.json");
    writeFileSync(packagePath, JSON.stringify(manifest));
    utimesSync(packagePath, 1700000000, 1700000000);
    writeFileSync(join(folder, "extension.ts"), "export { default } from './command.ts';");
    const session = await page.context().newCDPSession(page);
    const data = { items: [], files: [folder], dragOperationsMask: 1 };
    const installResponse = () =>
      page.waitForResponse(
        (entry) => entry.request().method() === "POST" && entry.url().endsWith(`/v1/projects/${id}/extensions/install`),
        { timeout: 20_000 },
      );
    const dialog = page.getByRole("dialog");
    const approve = dialog.getByRole("button", { name: "Trust and install" });
    let uploads = 0;
    page.on("request", (request) => {
      if (request.url().endsWith("/extensions/install")) uploads++;
    });
    for (const type of ["dragEnter", "dragOver", "drop"] as const)
      await session.send("Input.dispatchDragEvent", {
        type,
        x: Math.round(bounds.x + bounds.width / 2),
        y: Math.round(bounds.y + bounds.height / 2),
        data,
      });
    await expect(dialog).toContainText("test.folder-install-retry");
    expect(uploads).toBe(0);
    const [rejected] = await Promise.all([installResponse(), approve.click()]);
    expect(rejected.status(), await rejected.text()).toBe(422);
    const retry = dialog.getByRole("button", { name: "Retry", exact: true });
    await expect(retry).toBeVisible();
    const updated = join(folder, "updated.json");
    writeFileSync(updated, JSON.stringify({ ...manifest, version: "1.0.1" }));
    utimesSync(updated, 1700000003, 1700000003);
    renameSync(updated, packagePath);
    writeFileSync(
      join(folder, "command.ts"),
      `export default { commands: [{ id: "hello", ref: { kind: "command", id: "hello" }, title: "Hello", run() {} }] };`,
    );
    await retry.click();
    await expect(dialog).toContainText("1.0.1");
    expect(uploads).toBe(1);
    const [accepted] = await Promise.all([installResponse(), approve.click()]);
    expect(accepted.status(), await accepted.text()).toBe(201);
    await expect(page.getByTestId("extension-entry").filter({ hasText: manifest.displayName })).toBeVisible();
    await expect(retry).toHaveCount(0);
    await page.getByRole("button", { name: "Install extension", exact: true }).click();
    const [chooser] = await Promise.all([
      page.waitForEvent("filechooser"),
      page.getByRole("menuitem", { name: /this device/ }).click(),
    ]);
    writeFileSync(packagePath, "{");
    await chooser.setFiles(folder);
    await expect(retry).toBeVisible();
    writeFileSync(packagePath, JSON.stringify({ ...manifest, version: "1.0.2" }));
    const [reselect] = await Promise.all([page.waitForEvent("filechooser", { timeout: 5000 }), retry.click()]);
    await reselect.setFiles(folder);
    await expect(dialog).toContainText("test.folder-install-retry");
    await expect(dialog).toContainText("1.0.2");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    expect(uploads).toBe(2);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test("keyboard review pins a selected GitHub path and never replaces on cancellation or stale approval", async ({
  page,
  request,
}) => {
  const id = await openExtensions(page, request);
  const base = `**/v1/projects/${id}/extensions`;
  const url = "https://github.com/acme/tools";
  let commit = "a".repeat(40);
  const tool = {
    id: "acme.calendar",
    displayName: "Calendar",
    path: "extensions/calendar",
    version: "1.2.0",
    scope: "user",
    enginesPstdio: "*",
  };
  const expectedTarget = "b".repeat(64);
  const writes: unknown[] = [];
  await page.route(`${base}/inspect-github`, async (route) => {
    if (route.request().postDataJSON().ref.value === "missing")
      return route.fulfill({ status: 404, json: { code: "github_ref", error: "No matching revision." } });
    if (route.request().postDataJSON().ref.kind === "auto")
      return route.fulfill({ status: 409, json: { code: "ambiguous_ref", error: "Choose tag or branch." } });
    return route.fulfill({
      json: { url, commit, candidates: [tool, { ...tool, path: "old", incompatibleReason: "Unsupported version" }] },
    });
  });
  let switchOnly = true;
  await page.route(`${base}/install-target`, async (route) =>
    route.fulfill({
      json: {
        ...tool,
        project: "Demo",
        host: "Host",
        installName: tool.id,
        existing: {
          id: tool.id,
          version: "1.0.0",
          source: "/old",
          switchOnly,
          activeSource: switchOnly ? undefined : "/active",
          affectedProjects: ["Demo"],
          otherAffectedProjectCount: 2,
          localEdits: "present",
          expectedTarget,
        },
      },
    }),
  );
  await page.route(`${base}/install`, async (route) => {
    writes.push(route.request().postDataJSON());
    await route.fulfill({
      status: 409,
      json: { error: "Inspect again", code: writes.length === 1 ? "extension_target_changed" : "github_changed" },
    });
  });
  const trigger = page.getByRole("button", { name: "Install extension", exact: true });
  await trigger.press("Enter");
  await expect(page.getByRole("menuitem", { name: "Browse PSX" })).toBeVisible();
  await page.keyboard.press("Home");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("extensions-search")).toBeVisible();
  await page.getByRole("button", { name: "All extensions" }).click();
  await trigger.press("Enter");
  await expect(page.getByRole("menuitem", { name: /Install from GitHub/ })).toBeVisible();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("textbox", { name: "Repository URL" })).toBeVisible();
  await dialog.getByRole("textbox", { name: "Repository URL" }).fill(url);
  const revision = dialog.getByRole("textbox", { name: "Branch, tag or commit" });
  await revision.fill("missing");
  await dialog.getByRole("button", { name: "Find extensions" }).press("Enter");
  await expect(revision).toHaveAttribute("aria-invalid", "true");
  await revision.fill("stable");
  await dialog.getByRole("button", { name: "Find extensions" }).press("Enter");
  await dialog.getByRole("button", { name: "Tag", exact: true }).press("Enter");
  await expect(dialog.getByRole("button", { name: /Unsupported version/ })).toBeDisabled();
  const choose = dialog.getByRole("button", { name: /extensions\/calendar/ });
  await choose.press("Enter");
  await expect(dialog).toContainText(commit);
  await expect(dialog).toContainText("/old");
  await expect(dialog.getByRole("button", { name: "Trust and switch" })).toBeVisible();
  switchOnly = false;
  await dialog.getByRole("button", { name: "Back" }).press("Enter");
  await choose.press("Enter");
  await expect(dialog).toContainText(commit);
  await expect(dialog).toContainText("/active");
  await expect(dialog).toContainText("/old");
  expect(writes).toEqual([]);
  await dialog.getByRole("button", { name: "Trust and replace" }).press("Enter");
  await expect(dialog.getByRole("button", { name: "Retry" })).toBeVisible();
  expect(writes).toEqual([
    {
      installName: tool.id,
      force: true,
      expectedTarget,
      source: { kind: "github", url, commit, path: tool.path, expectedId: tool.id, trustSource: true },
    },
  ]);
  await dialog.getByRole("button", { name: "Retry" }).click();
  await dialog.getByRole("button", { name: "Trust and replace" }).click();
  await expect(revision).toHaveValue("stable");
  commit = "c".repeat(40);
  await dialog.getByRole("button", { name: "Find extensions" }).click();
  await dialog.getByRole("button", { name: "Tag", exact: true }).click();
  await choose.click();
  await expect(dialog).toContainText(commit);
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  expect(writes).toHaveLength(2);
});
