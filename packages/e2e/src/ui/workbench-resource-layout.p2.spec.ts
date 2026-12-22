import { rmSync } from "node:fs";
import { defaultPageResourceCodec } from "@pstdio/sdk/extensions";
import { folderProjectInput } from "../helpers/folder-project";
import { type APIRequestContext, expect, type Page, test } from "../scripts/session-test";
import { uiOrigin as apiBase } from "../ui-server";
import { showSidenavEntry } from "./helpers/sidenav-navigation";
import { createGitRepo } from "./helpers/workspace-session-attempt";

const createProject = async (request: APIRequestContext, folderPath?: string) => {
  const response = await request.post(`${apiBase}/v1/projects`, {
    data: folderProjectInput({ name: "Resource layout restore" }, folderPath),
  });
  expect(response.ok()).toBe(true);
  return (await response.json()) as { id: string };
};

const prepareDashboard = async (page: Page, projectId: string) => {
  await page.addInitScript(
    ({ selectedProjectId }) => {
      localStorage.setItem("onboarding-complete", "true");
      localStorage.setItem("selected-agent", "pstdio.workbench-fixture.harness.fake");
      localStorage.setItem("dashboard-wb2:selected-project:global", selectedProjectId);
      localStorage.setItem(
        `pstdio-project-settings/projects/${selectedProjectId}/values`,
        JSON.stringify({
          state: {
            lastSelectedAgent: "pstdio.workbench-fixture.harness.fake",
            lastSelectedModels: [],
            lastSelectedBranches: [],
            sessionModalState: "closed",
            selectedSessionId: null,
          },
          version: 0,
        }),
      );
    },
    { selectedProjectId: projectId },
  );
};

const openWorkspace = async (page: Page, shorthand: string) => {
  const row = page
    .getByRole("region", { name: "Main", exact: true })
    .getByRole("option")
    .filter({ hasText: shorthand })
    .first();
  await expect(row).toBeVisible();
  await row.click();
  await expect(
    page.locator('[data-workbench-tab-tray="main"]').getByRole("tab", { name: "Files", exact: true }),
  ).toBeVisible();
};

test("keeps the mode's side panel preference across resources and reload", async ({ page, request }) => {
  test.slow();
  const repoRoot = createGitRepo("pstdio-resource-layout-", "resource layout restore e2e");
  const project = await createProject(request, repoRoot);

  try {
    // A linked session can automatically reveal Side and override the shared mode preference.
    const createWorkspace = async () => {
      const response = await request.post(`${apiBase}/v1/workspaces`, {
        data: { project_id: project.id, provider_id: "pstdio.worktree", params: {} },
      });
      expect(response.status()).toBe(201);
      return (await response.json()) as { id: string; workspace_shorthand: string };
    };
    const workspaceA = await createWorkspace();
    const workspaceB = await createWorkspace();

    await prepareDashboard(page, project.id);
    await page.goto(`/projects/${project.id}/`);
    const workspacesNavigation = await showSidenavEntry(page, "Workspaces");
    await workspacesNavigation.click();

    await openWorkspace(page, workspaceA.workspace_shorthand);
    await page.getByRole("button", { name: "Show Side Panel" }).click();
    const separator = page.getByRole("separator", { name: "Resize Side Panel" });
    await separator.press("ArrowLeft");
    await separator.press("ArrowLeft");
    const workspaceASize = await separator.getAttribute("aria-valuenow");
    expect(workspaceASize).not.toBeNull();

    await page.getByRole("button", { name: "Back to project", exact: true }).click();
    await workspacesNavigation.click();
    await openWorkspace(page, workspaceB.workspace_shorthand);
    await expect(separator).toBeVisible();
    await expect(separator).toHaveAttribute("aria-valuenow", workspaceASize!);
    await page.getByRole("button", { name: "Hide Side Panel", exact: true }).click();

    await page.getByRole("button", { name: "Back to project", exact: true }).click();
    await workspacesNavigation.click();
    await openWorkspace(page, workspaceA.workspace_shorthand);
    await expect(page.getByRole("region", { name: "Side Panel" })).not.toBeVisible();
    await page.getByRole("button", { name: "Show Side Panel", exact: true }).click();
    await expect(separator).toBeVisible();
    await expect(separator).toHaveAttribute("aria-valuenow", workspaceASize!);

    await page.reload();
    await expect(separator).toBeVisible();
    await expect(separator).toHaveAttribute("aria-valuenow", workspaceASize!);
    await expect(page).toHaveURL(
      (url) => defaultPageResourceCodec.fromUri(url.searchParams.get("resource") ?? "")?.id === workspaceA.id,
    );
  } finally {
    rmSync(repoRoot, { recursive: true, force: true });
  }
});
