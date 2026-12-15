import { existsSync, rmSync } from "node:fs";
import { folderProjectInput } from "../helpers/folder-project";
import { createPlannerTicket, executePlannerCommand } from "../helpers/planner-api";
import { expect, test } from "../scripts/session-test";
import { uiOrigin } from "../ui-server";
import { openTicketInMain } from "./helpers/open-ticket-in-main";
import { showSidenavEntry } from "./helpers/sidenav-navigation";

test("ticket work opens a shared non-Git folder and loads files without Git requests", async ({ page, request }) => {
  const home = await (await request.get(`${uiOrigin}/v1/filesystem/list`)).json();
  const directory = await request.post(`${uiOrigin}/v1/filesystem/directories`, {
    data: { parent_path: home.currentPath, name: `shared-ticket-${crypto.randomUUID()}` },
  });
  expect(directory.ok()).toBe(true);
  const { path } = await directory.json();
  let projectId: string | undefined;
  try {
    const created = await request.post(`${uiOrigin}/v1/projects`, { data: folderProjectInput({}, path) });
    expect(created.ok()).toBe(true);
    projectId = (await created.json()).id;
    const workspaceUrl = `${uiOrigin}/v1/projects/${projectId}/workspaces`;
    const [workspace] = (await (await request.get(workspaceUrl)).json()).items;
    const providers = (
      await (await request.get(`${uiOrigin}/v1/projects/${projectId}/workspace-providers/query`)).json()
    ).items;
    expect(providers.some((provider: { id: string }) => provider.id === "pstdio.worktree")).toBe(false);
    const file = await request.post(`${uiOrigin}/v1/workspaces/${workspace.id}/file?path=notes.md`, {
      data: { content: "# Shared notes\n\nThese files belong to the selected folder.\n" },
    });
    expect(file.ok()).toBe(true);
    const ticket = await createPlannerTicket(request, uiOrigin, projectId!, { content: "# Plain folder ticket" });
    await page.addInitScript((id) => localStorage.setItem("dashboard-wb2:selected-project:global", id), projectId!);
    const gitRequests: string[] = [];
    page.on("request", (request) => {
      if (/\/v1\/workspaces\/[^/]+\/diff/.test(request.url())) gitRequests.push(request.url());
    });
    await page.goto(`/projects/${projectId}/extensions/pstdio.planner/tickets`);
    const workspaceNavigation = await showSidenavEntry(page, "Workspaces");
    await workspaceNavigation.hover();
    await expect(workspaceNavigation.getByRole("button", { name: "New workspace", exact: true })).toHaveCount(0);
    await workspaceNavigation.click();
    await expect(
      page.getByRole("region", { name: "Main", exact: true }).getByRole("option").filter({ hasText: workspace.name }),
    ).toBeVisible();
    const providerRoute = `**/v1/projects/${projectId}/workspace-providers/query`;
    await page.route(providerRoute, (route) => route.fulfill({ status: 503, body: "Provider catalog unavailable" }));
    await page.reload();
    await expect(workspaceNavigation).toBeVisible();
    await workspaceNavigation.hover();
    await expect(workspaceNavigation.getByRole("button", { name: "New workspace", exact: true })).toHaveCount(0);
    await expect(
      page.getByRole("region", { name: "Main", exact: true }).getByRole("option").filter({ hasText: workspace.name }),
    ).toBeVisible();
    await page.unroute(providerRoute);
    await page.goto(`/projects/${projectId}/extensions/pstdio.planner/tickets`);
    await openTicketInMain(page, page.getByTestId("renderer-card").getByText("Plain folder ticket", { exact: true }));
    const sidenav = page.locator('[data-workbench-region="sidenav"]');
    await expect(
      sidenav.getByRole("option", { name: `${ticket.shorthand} ${ticket.title}`, exact: true }),
    ).toBeVisible();
    const projectFolder = sidenav.getByRole("option", { name: "Project folder", exact: true });
    await expect(projectFolder).toHaveCount(0);
    await executePlannerCommand(request, uiOrigin, projectId!, "link", { id: ticket.id, workspace: workspace.id });
    await page.reload();
    await expect(projectFolder).toBeVisible();
    await sidenav.getByText("Workspaces", { exact: true }).hover();
    await expect(sidenav.getByRole("button", { name: "Create workspace", exact: true })).toHaveCount(0);
    await projectFolder.click();
    // The ticket's linked folder previews in Side, where its files are in the Side menu.
    const filesOpener = page
      .locator('[data-workbench-region="side"]')
      .getByRole("button", { name: /^(Open|Close) Side left menu$/ });
    if ((await filesOpener.getAttribute("aria-expanded")) !== "true") await filesOpener.click();
    await expect(filesOpener).toHaveAttribute("aria-expanded", "true");
    const sideFiles = page.getByRole("dialog", { name: "Files", exact: true });
    await expect(sideFiles.getByRole("option", { name: "notes.md", exact: true })).toBeVisible();
    // Pointer events from portaled menu content must not dock its owner's header.
    const owner = page.locator('[data-workbench-menu-bounds="side"]');
    await expect
      .poll(async () => {
        const menu = (await sideFiles.boundingBox())!,
          bounds = (await owner.boundingBox())!;
        return Math.abs(menu.x - bounds.x);
      })
      .toBeLessThan(2);
    const bubble = (await sideFiles.boundingBox())!;
    expect(bubble.height).toBeLessThan(200);
    expect(bubble.height).toBeLessThanOrEqual((await owner.boundingBox())!.height);
    await page.mouse.move(bubble.x + 20, bubble.y + bubble.height - 32);
    await page.mouse.down();
    await page.mouse.move(bubble.x + 40, bubble.y + bubble.height - 16, { steps: 5 });
    await expect(page.locator("[data-menu-header-drop]")).toHaveCount(0);
    await page.mouse.up();
    await expect(page.locator('[data-workbench-content-header="side"]')).toHaveAttribute(
      "data-menu-header-position",
      "top",
    );
    // A non-Git folder adds no Changes view.
    await expect(page.getByRole("tab", { name: "Changes" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Changes", exact: true })).toHaveCount(0);
    const filesTabs = page.locator('[data-workbench-panel-header="side"]').getByRole("tab");
    await expect(filesTabs).toHaveCount(1);
    await filesTabs.first().click({ button: "right" });
    await page.getByRole("menuitem", { name: "Pin tab", exact: true }).click();
    await sideFiles.getByRole("option", { name: "notes.md", exact: true }).click();
    await expect(filesTabs).toHaveCount(1);
    await expect(page.locator(".monaco-editor .view-lines")).toContainText("Shared notes");
    expect(gitRequests).toEqual([]);
    expect((await (await request.get(workspaceUrl)).json()).items).toEqual([
      expect.objectContaining({
        id: workspace.id,
        root_path: path,
        is_default: true,
        anchors_json: [expect.objectContaining({ type: "ticket", id: ticket.id })],
      }),
    ]);
    await executePlannerCommand(request, uiOrigin, projectId!, "archive-ticket", { ticket: ticket.id });
    expect((await (await request.get(workspaceUrl)).json()).items).toEqual([
      expect.objectContaining({ id: workspace.id, archived: false }),
    ]);
  } finally {
    if (projectId) await request.delete(`${uiOrigin}/v1/projects/${projectId}`);
    if (existsSync(path)) rmSync(path, { recursive: true, force: true });
  }
});
