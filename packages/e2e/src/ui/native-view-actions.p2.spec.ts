import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { EXTENSION_API_VERSION } from "pstdio-api-contracts/extension-kernel";
import { folderProjectInput } from "../helpers/folder-project";
import { uiOrigin } from "../ui-server";

const repoRoot = resolve(import.meta.dirname, "../../../..");
let cleanup: { sourcePath: string; projectId?: string } | undefined;

test.afterEach(async ({ request }) => {
  const owned = cleanup;
  cleanup = undefined;
  if (!owned) return;
  try {
    if (owned.projectId) {
      const response = await request.delete(`${uiOrigin}/v1/projects/${owned.projectId}`);
      expect(response.ok()).toBe(true);
    }
  } finally {
    rmSync(owned.sourcePath, { force: true, recursive: true });
  }
});

test.beforeEach(async ({ page, request }) => {
  const parent = join(repoRoot, "__test-tmp__");
  mkdirSync(parent, { recursive: true });
  const sourcePath = mkdtempSync(join(parent, "native-actions-"));
  cleanup = { sourcePath };
  execFileSync("bun", [
    "build",
    join(import.meta.dirname, "../fixtures/native-view-actions/extension.ts"),
    "--target=bun",
    "--outfile",
    join(sourcePath, "extension.ts"),
  ]);
  const pstdio = { processEnvironment: ["EXPERIMENT_ACCESS_TOKEN"] };
  writeFileSync(
    join(sourcePath, "package.json"),
    JSON.stringify({
      name: "native-actions",
      publisher: "e2e",
      version: "0.1.0",
      main: "extension.ts",
      pstdio,
      type: "module",
      engines: { pstdio: `^${EXTENSION_API_VERSION}` },
    }),
  );
  const projectPath = join(sourcePath, "project");
  mkdirSync(projectPath);
  const project = await request.post(`${uiOrigin}/v1/projects`, {
    data: folderProjectInput({ name: "Native view actions" }, projectPath),
  });
  expect(project.ok(), await project.text()).toBe(true);
  const { id: projectId } = (await project.json()) as { id: string };
  cleanup.projectId = projectId;
  const enabled = await request.post(
    `${uiOrigin}/v1/projects/${projectId}/extensions/installed/native-actions/enable`,
    {
      data: {
        displayName: "Native actions",
        extensionId: "e2e.native-actions",
        manifest: { id: "e2e.native-actions", name: "native-actions", pstdio },
        name: "native-actions",
        sourceHash: "native-actions",
        sourceKind: "local_path",
        sourcePath,
        sourceRef: null,
        version: "0.1.0",
      },
    },
  );
  expect(enabled.ok()).toBe(true);
  await page.addInitScript((id) => {
    localStorage.setItem("onboarding-complete", "true");
    localStorage.setItem("dashboard-wb2:selected-project:global", id);
  }, projectId);
});

test("native view actions load dependent options and submit explicit values", async ({ page }) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  const projectId = cleanup!.projectId!;
  for (const view of ["table", "board"]) {
    await page.goto(`/projects/${projectId}/extensions/e2e.native-actions/${view}`);
    await page.getByRole("button", { name: "Copy experiment reference", exact: true }).click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe("experiment-reference");
    const action = page.getByRole("button", { name: "Run experiment", exact: true });
    await expect(action).toBeVisible();
    await expect(page.getByRole("button", { name: "Disabled experiment" })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Hidden experiment" })).toHaveCount(0);
    await action.click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "a,b", exact: true }).click();
    await expect(page.getByText("Known tag", { exact: true })).toBeVisible();
    await page.getByPlaceholder("Search options…").fill("new,tag");
    await page.getByText('Use "new,tag"', { exact: true }).click();
    await page.keyboard.press("Escape");
    if (view === "table") {
      await dialog.getByRole("button", { name: "Select region", exact: true }).click();
      await page.getByRole("menuitemradio", { name: "Error", exact: true }).click();
      await expect(dialog.getByText("Options unavailable", { exact: true })).toBeVisible();
      await dialog.getByRole("button", { name: "Retry", exact: true }).click();
      await expect(dialog.getByText("Options unavailable", { exact: true })).toHaveCount(0);
      await dialog.getByRole("button", { name: "Error", exact: true }).click();
      await page.getByRole("menuitemradio", { name: "Empty", exact: true }).click();
      await expect(dialog.getByText("No options available.", { exact: true })).toBeVisible();
      await expect(dialog.getByRole("button", { name: "Start experiment" })).toBeDisabled();
    }
    await dialog.getByRole("button", { name: /Select region|Europe|America|Empty/ }).click();
    await page.getByRole("menuitemradio", { name: "Europe", exact: true }).click();
    // The initial dependent choices must finish before holding the next refresh.
    await expect(dialog.getByRole("button", { name: /Select locale|German|English/ })).toBeEnabled();
    // Blurring a dependent search into its picker must not destroy the popup during refresh.
    let releaseChoices!: () => void;
    let choicesRequested!: () => void;
    const heldChoices = new Promise<void>((resolve) => {
      releaseChoices = resolve;
    });
    const requestedChoices = new Promise<void>((resolve) => {
      choicesRequested = resolve;
    });
    const choicesRoute = "**/commands/e2e.native-actions.command.locales/execute";
    await page.route(choicesRoute, async (route) => {
      choicesRequested();
      await heldChoices;
      await route.continue();
    });
    try {
      await dialog.getByRole("textbox", { name: "Search locales", exact: true }).fill("Ger");
      await dialog.getByRole("button", { name: /Select locale|German|English/ }).click();
      await requestedChoices;
      const popup = page.getByRole("menu");
      await expect(popup).toBeVisible();
      await expect(page.getByRole("menuitemradio", { name: "German", exact: true })).toBeDisabled();
      await expect(dialog.getByRole("button", { name: "Start experiment" })).toBeDisabled();
      releaseChoices();
      await expect(page.getByRole("menuitemradio", { name: "German", exact: true })).toBeEnabled();
      await expect(popup).toBeVisible();
      await page.keyboard.press("ArrowDown");
      // This composite uses virtual item focus; DOM focus stays on the menu.
      const german = page.getByRole("menuitemradio", { name: "German", exact: true });
      await expect(popup).toBeFocused();
      await expect(popup).toHaveAttribute("aria-activedescendant", (await german.getAttribute("id"))!);
      await page.keyboard.press("Enter");
    } finally {
      releaseChoices();
      await page.unrouteAll({ behavior: "wait" });
    }
    await expect(dialog.getByRole("button", { name: "Start experiment" })).toBeEnabled();
    await dialog.getByRole("button", { name: /Select region|Europe|America|Empty/ }).click();
    await page.getByRole("menuitemradio", { name: "America", exact: true }).click();
    await expect(dialog.getByRole("button", { name: "Start experiment" })).toBeDisabled();
    await dialog.getByRole("button", { name: /Select locale|German|English/ }).click();
    await page.getByRole("menuitemradio", { name: "English", exact: true }).click();
    const submission = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        response.url().includes("/commands/e2e.native-actions.command.run/execute"),
    );
    await dialog.getByRole("button", { name: "Start experiment" }).click();
    const response = await submission;
    expect(response.ok()).toBe(true);
    const { outcome } = await response.json();
    expect(outcome.ok).toBe(true);
    expect(outcome.value).toEqual({
      source: "toolbar",
      tags: ["a,b", "new,tag"],
      search: "Ger",
      region: "us",
      locale: "en",
    });
    await expect(dialog).toHaveCount(0);
  }
  await page.getByRole("option", { name: "Settings", exact: true }).click();
  const submenu = page.getByRole("region", { name: "Settings navigation" }).getByText("Experiments", { exact: true });
  const panel = page.getByRole("option", { name: "Experiment settings", exact: true });
  await expect(submenu).toBeVisible();
  await expect(panel).toBeHidden();
  await submenu.click();
  await expect(panel).toBeVisible();
  await submenu.click();
  await expect(panel).toBeHidden();
  await submenu.click();
  await panel.click();
  const provider = page.getByRole("button", { name: "Experiment provider" });
  await expect(provider).toHaveAttribute("aria-expanded", "false");
  await provider.click();
  const section = page.locator("section").filter({ has: provider });
  const credential = page.getByLabel("Experiment token", { exact: true });
  await expect(credential).toBeVisible();
  await section.getByRole("button", { name: "Actions for Experiment settings" }).click();
  await page.getByRole("menuitem", { name: "Advanced experiment" }).click();
  await expect(page.getByRole("button", { name: "Apply advanced settings" })).toBeVisible();
  await expect(page.getByText("Local note", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Europe", exact: true }).click();
  await page.getByRole("menuitemradio", { name: "America", exact: true }).click();
  await expect(page.getByText("Local note", { exact: true })).toBeHidden();
  await page.keyboard.press("Escape");
  const runExperiment = section.getByRole("button", { name: "Run experiment", exact: true });
  await expect(runExperiment).toBeVisible();
  await provider.click();
  await expect(provider).toHaveAttribute("aria-expanded", "false");
  await expect(credential).toBeHidden();
  await runExperiment.click();
  await expect(page.getByRole("button", { name: "Start experiment" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(provider).toHaveAttribute("aria-expanded", "false");
  await expect(credential).toBeHidden();
});

test("manage a credential in the extension's own settings", async ({ page, request }) => {
  const projectId = cleanup!.projectId!;
  await page.goto(`/projects/${projectId}/extensions/e2e.native-actions/table`);
  await page.getByRole("option", { name: "Settings", exact: true }).click();
  const nav = page.getByRole("region", { name: "Settings navigation" });
  await expect(nav.getByText("Environment access", { exact: true })).toHaveCount(0);
  await nav.getByText("Experiments", { exact: true }).click();
  await nav.getByText("Experiment settings", { exact: true }).click();
  await page.getByRole("button", { name: "Experiment provider" }).click();
  const credential = page.getByLabel("Experiment token", { exact: true });
  await expect(credential).toHaveAttribute("type", "password");
  const save = page.getByRole("button", { name: "Save", exact: true });
  const remove = page.getByRole("button", { name: "Remove Experiment token", exact: true });
  const endpoint = `${uiOrigin}/v1/projects/${projectId}/extension-process-environment/e2e.native-actions`;
  const permission = await (await request.get(endpoint)).json();
  const writes: unknown[] = [];
  let storedNames: string[] = [];
  // The host gets the synthetic password. Remounts after Save and Reset read only its presence.
  await page.route(endpoint, async (route) => {
    if (["PUT", "PATCH"].includes(route.request().method())) {
      const { credentials } = route.request().postDataJSON();
      writes.push([route.request().method(), credentials]);
      storedNames = credentials.EXPERIMENT_ACCESS_TOKEN ? ["EXPERIMENT_ACCESS_TOKEN"] : [];
    }
    await route.fulfill({ json: { ...permission, storedNames, granted: storedNames } });
  });
  await credential.fill("synthetic-token");
  await save.click();
  await expect(remove).toBeVisible();
  await expect(credential).toHaveValue("");
  await remove.click();
  await expect(credential).toBeDisabled();
  await page.getByRole("button", { name: "Reset", exact: true }).click();
  await expect(credential).toBeEnabled();
  await remove.click();
  await save.click();
  await expect(remove).toHaveCount(0);
  expect(writes).toEqual([
    ["PUT", { EXPERIMENT_ACCESS_TOKEN: "synthetic-token" }],
    ["PATCH", { EXPERIMENT_ACCESS_TOKEN: null }],
  ]);
  await page.unroute(endpoint);
});
