import { type APIRequestContext, expect, type Page, test } from "@playwright/test";
import { folderProjectInput } from "../helpers/folder-project";

const codex = "pstdio.harness-codex.harness.codex";

const createSingleHarnessProject = async (request: APIRequestContext, name: string) => {
  const response = await request.post("/v1/projects", { data: folderProjectInput({ name, agents: [codex] }) });
  expect(response.ok()).toBe(true);
  return (await response.json()) as { id: string; default_agent_id: string | null };
};

const openHarnessPicker = async (page: Page) => {
  await page.getByRole("option", { name: "Settings", exact: true }).click();
  await page.getByRole("dialog", { name: "Runtime" }).getByRole("button", { name: "Select model" }).click();
  return page.getByRole("menuitem", { name: "Select Harness" });
};

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (window === window.top) localStorage.setItem("onboarding-complete", "true");
  });
});

// Critical: a project with one enabled harness must be able to save its first default.
test("saves the only enabled harness and a model as the project defaults", async ({ page, request }) => {
  const { id, default_agent_id } = await createSingleHarnessProject(request, "Single harness defaults");
  expect(default_agent_id).toBeNull();
  const harnesses = await request.get(`/v1/agents/query?projectId=${id}`);
  expect(harnesses.ok()).toBe(true);
  expect((await harnesses.json()).items.map(({ id }: { id: string }) => id)).toEqual([codex]);

  // Model discovery is supplied by the agent CLI, which is optional in browser CI.
  await page.route(`**/v1/agents/${codex}/models?projectId=${id}`, (route) =>
    route.fulfill({
      json: [
        { id: "base-model", isDefault: true },
        { id: "alternate-model", label: "Alternate model" },
      ],
    }),
  );
  await page.goto(`/projects/${id}/`);
  const picker = await openHarnessPicker(page);
  await expect(picker).toBeEnabled();
  await picker.click();
  await page.getByRole("menuitem", { name: "Codex", exact: true }).click();
  await expect.poll(async () => (await (await request.get(`/v1/projects/${id}`)).json()).default_agent_id).toBe(codex);
  await page.getByRole("menuitem", { name: "Alternate model", exact: true }).click();
  await expect
    .poll(async () => (await (await request.get(`/v1/projects/${id}`)).json()).default_agent_model)
    .toBe("alternate-model");
});

// Critical: a cached empty default would let a harness selection clear a model saved by another client.
test("protects a saved model when Runtime settings cannot refresh cached defaults", async ({ page, request }) => {
  const { id } = await createSingleHarnessProject(request, "Saved harness defaults");
  const projectPath = `/v1/projects/${id}`;
  await page.goto(`/projects/${id}/`);
  await expect(await openHarnessPicker(page)).toBeEnabled();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Close Runtime", exact: true }).click();

  const saved = await request.patch(projectPath, {
    data: { default_agent_id: codex, default_agent_model: "saved-model" },
  });
  expect(saved.ok()).toBe(true);

  const refreshStarted = Promise.withResolvers<void>();
  const finishRefresh = Promise.withResolvers<void>();
  await page.route(`**${projectPath}`, async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    refreshStarted.resolve();
    await finishRefresh.promise;
    await route.fulfill({ status: 503 });
  });
  try {
    const failedRead = page.waitForResponse(
      (response) => response.url().endsWith(projectPath) && response.status() === 503,
    );
    const picker = await openHarnessPicker(page);
    await refreshStarted.promise;
    await expect(picker).toBeDisabled();
    finishRefresh.resolve();
    await failedRead;
    await expect(picker).toBeDisabled();
  } finally {
    finishRefresh.resolve();
  }
  expect(await (await request.get(projectPath)).json()).toMatchObject({ default_agent_model: "saved-model" });
});
