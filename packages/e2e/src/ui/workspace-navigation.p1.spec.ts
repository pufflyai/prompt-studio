import { rmSync } from "node:fs";
import { folderProjectInput } from "../helpers/folder-project";
import { expect, test } from "../scripts/session-test";
import { uiOrigin } from "../ui-server";
import { showSidenavEntry } from "./helpers/sidenav-navigation";
import { createGitRepo } from "./helpers/workspace-session-attempt";

// Critical risk: an open workspace must show only its own sessions and keep the project tools within reach.
test("project files and workspaces keep the project navigation, and a workspace lists its own sessions", async ({
  page,
  request,
}) => {
  const repoRoot = createGitRepo("pstdio-workspace-navigation-", "Workspace navigation");
  let projectId: string | undefined;
  try {
    const created = await request.post(`${uiOrigin}/v1/projects`, {
      data: folderProjectInput({ name: "Workspace navigation" }, repoRoot),
    });
    expect(created.ok()).toBe(true);
    projectId = (await created.json()).id;
    const workspaces = (await (await request.get(`${uiOrigin}/v1/projects/${projectId}/workspaces`)).json()).items;
    const folder = workspaces.find((workspace: { is_default: boolean }) => workspace.is_default);
    const response = await request.post(`${uiOrigin}/v1/workspaces`, {
      data: { project_id: projectId, provider_id: "pstdio.worktree", params: {} },
    });
    expect(response.ok()).toBe(true);
    const workspace = await response.json();
    for (const [id, title] of [
      [folder.id, "Folder session"],
      [workspace.id, "Workspace session"],
    ]) {
      const session = await request.post(`${uiOrigin}/v1/sessions`, {
        data: {
          project_id: projectId,
          workspace_id: id,
          title,
          prompt: title,
          agent: "pstdio.workbench-fixture.harness.fake",
        },
      });
      expect(session.ok()).toBe(true);
    }
    await page.addInitScript((id) => {
      localStorage.setItem("onboarding-complete", "true");
      localStorage.setItem("dashboard-wb2:selected-project:global", id);
    }, projectId!);
    await page.goto(`/projects/${projectId}`);
    const sidenav = page.locator('[data-workbench-region="sidenav"]');
    await (await showSidenavEntry(page, "Files")).click();
    await expect(page).toHaveURL(/\/extensions\/pstdio\.files\/files\?/);
    await expect(sidenav.locator('[data-tree-list-node-id="workspace-sessions"]')).toHaveCount(0);
    await (await showSidenavEntry(page, "Workspaces")).click();
    await page
      .getByRole("region", { name: "Main", exact: true })
      .getByRole("option")
      .filter({ hasText: workspace.workspace_shorthand })
      .first()
      .click();
    await expect(page).toHaveURL(/\/extensions\/pstdio\.workspaces\/workspace\?/);
    await expect(page.getByRole("tab", { name: "Related resources" })).toHaveCount(0);
    const links = page.getByRole("dialog", { name: "Related resources" });
    await page.getByRole("button", { name: "Related resources", exact: true }).click();
    await expect(links).toBeVisible();
    const session = links.getByRole("option", { name: "Workspace session" });
    await expect(session).toBeInViewport();
    await expect(links.getByRole("option", { name: "Folder session" })).toHaveCount(0);
    await session.click();
    await expect(links).toBeHidden();
    await expect(page.getByTestId("content-editable").filter({ visible: true }).last()).toBeEditable();
    await expect(await showSidenavEntry(page, "Workspaces")).toBeVisible();
    await expect(sidenav.locator('[data-tree-list-node-id="workspace-sessions"]')).toHaveCount(0);
  } finally {
    if (projectId) await request.delete(`${uiOrigin}/v1/projects/${projectId}`);
    rmSync(repoRoot, { recursive: true, force: true });
  }
});
