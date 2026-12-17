import { expect, test } from "@playwright/test";
import { folderProjectInput } from "../helpers/folder-project";

// Critical: a project with one enabled harness must be able to save its first default.
test("saves the only enabled harness as the project default from Runtime settings", async ({ page, request }) => {
  const codex = "pstdio.harness-codex.harness.codex";
  const response = await request.post("/v1/projects", {
    data: folderProjectInput({ name: "Single harness defaults", agents: [codex] }),
  });
  expect(response.ok()).toBe(true);
  const { id, default_agent_id } = await response.json();
  expect(default_agent_id).toBeNull();
  const harnesses = await request.get(`/v1/agents/query?projectId=${id}`);
  expect(harnesses.ok()).toBe(true);
  expect((await harnesses.json()).items.map(({ id }: { id: string }) => id)).toEqual([codex]);

  await page.addInitScript(() => {
    if (window === window.top) localStorage.setItem("onboarding-complete", "true");
  });
  await page.goto(`/projects/${id}/`);
  await page.getByRole("option", { name: "Settings", exact: true }).click();
  await page.getByRole("dialog", { name: "Runtime" }).getByRole("button", { name: "Select model" }).click();
  await expect(page.getByRole("menuitem", { name: "Select Harness" })).toBeEnabled();
  await page.getByRole("menuitem", { name: "Select Harness" }).click();
  await page.getByRole("menuitem", { name: "Codex", exact: true }).click();
  await expect.poll(async () => (await (await request.get(`/v1/projects/${id}`)).json()).default_agent_id).toBe(codex);
});
