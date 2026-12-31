import { execSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { folderProjectInput } from "../helpers/folder-project";
import { createPlannerTicket, startPlannerWork } from "../helpers/planner-api";
import { openViewActions, viewAction } from "../helpers/view-actions";
import { expect, test } from "../scripts/session-test";
import { uiOrigin as apiBase } from "../ui-server";
import {
  exerciseWorkspaceFileOperations,
  expectFoldersBeforeFiles,
  expectWorkspaceDocument,
  openWorkspace,
  prepareDashboard,
} from "./helpers/workspace-files";
import { createGitRepo } from "./helpers/workspace-session-attempt";

// Critical risks: the installed extension must preserve editing, keyboard save, destructive
// confirmations, document restoration and lazy Changes while using only public callbacks.
test("browses and edits workspace files, then refreshes the lazy diff", async ({ page, request, context }) => {
  test.slow();
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const root = createGitRepo("pstdio-workspace-files-", "Workspace files e2e");
  const created = await request.post(`${apiBase}/v1/projects`, {
    data: folderProjectInput({ name: "Workspace Files" }, root),
  });
  expect(created.ok()).toBe(true);
  const project = await created.json();
  let workspaceId: string | undefined;
  try {
    mkdirSync(join(root, "assets"));
    mkdirSync(join(root, "zzz-folder"));
    writeFileSync(join(root, "LICENSE"), "Test license\n");
    writeFileSync(join(root, "zzz-folder/keep.txt"), "folder ordering\n");
    writeFileSync(
      join(root, "assets/logo.png"),
      Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
        "base64",
      ),
    );
    execSync('git add LICENSE assets/logo.png zzz-folder/keep.txt && git commit -m "Browse fixtures"', {
      cwd: root,
      stdio: "pipe",
    });
    const ticket = await createPlannerTicket(request, apiBase, project.id, { content: "Workspace editor" });
    const attempt = await startPlannerWork(request, apiBase, project.id, { ticketId: ticket.id });
    workspaceId = attempt.workspace.id;
    const worktreePath = attempt.workspace.root_path;
    writeFileSync(join(worktreePath, "changed.ts"), "export const before = true;\n");
    execSync('git add changed.ts && git commit -m "Changed file"', { cwd: worktreePath, stdio: "pipe" });
    const commands: string[] = [];
    page.on("request", (request) => {
      if (request.method() === "POST" && request.url().includes("/extensions/commands/"))
        commands.push(new URL(request.url()).pathname);
    });
    await prepareDashboard(page, project.id);
    await page.goto(`/projects/${project.id}/extensions/pstdio.pstdio-workspaces/workspaces`);
    await openWorkspace(page, attempt.workspace.workspace_shorthand);
    const filesTab = page.getByRole("tab", { name: "Files", exact: true });
    const changesTab = page.getByRole("tab", { name: "Changes", exact: true });
    await expect(filesTab).toHaveAttribute("aria-selected", "true");
    expect(commands.filter((id) => id.includes(".command.read-diff/"))).toEqual([]);
    const treeToggle = page
      .locator('[data-workbench-panel="main"] header')
      .getByRole("button", { name: /^(Open|Close) Files$/ });
    await expect(treeToggle).toBeVisible();
    await changesTab.click();
    await expect(treeToggle).toBeHidden();
    const changes = page.frameLocator('iframe[title="Changes"]:visible');
    const viewer = changes.getByTestId("diff-viewer");
    await expect(viewer).toBeVisible();
    await expect.poll(() => commands.filter((id) => id.includes(".command.read-changes/")).length).toBe(1);
    await expect.poll(() => commands.filter((id) => id.includes(".command.read-diff/")).length).toBe(1);
    await filesTab.click();
    const tree = page.getByRole("region", { name: "Files", exact: true });
    const search = page.getByRole("textbox", { name: "Search files" });
    await expectFoldersBeforeFiles(tree);
    const assets = tree.getByRole("option", { name: "assets", exact: true });
    await assets.click();
    await tree.getByRole("option", { name: "logo.png", exact: true }).click();
    await expect(page.getByRole("img", { name: "logo.png", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Search files" }).click();
    await search.fill("README");
    await tree.getByRole("option", { name: "README.md", exact: true }).click();
    const editor = page.locator(".monaco-editor").filter({ visible: true });
    await expect(editor).toBeVisible();
    await expect(page).toHaveURL(/document=README.md/);
    // The session beside this workspace leaves a narrow strip for tabs, file controls and links.
    const workspace = page.locator('[data-workbench-panel="main"]');
    const path = workspace.getByLabel("File path README.md", { exact: true });
    const links = workspace.getByRole("button", { name: "Related resources", exact: true });
    await expect(path).toBeInViewport();
    await expect(links).toBeInViewport();
    const tabRow = workspace
      .locator("[data-view-tabs] > div:first-child")
      .filter({ has: page.getByRole("tab", { name: "Changes", exact: true }) });
    await expect(tabRow).toBeVisible();
    await expect(treeToggle).toBeVisible();
    await expect(
      page.locator('[data-workbench-panel-header="main"]').getByRole("button", { name: /^(Open|Close) Files$/ }),
    ).toHaveCount(0);
    await expect(tabRow.getByRole("button", { name: /^(Open|Close) Files$/ })).toHaveCount(0);
    await expect(
      workspace.locator("header").filter({ has: search }).getByRole("button", { name: "Close Files" }),
    ).toBeVisible();
    await expect(tabRow.getByRole("textbox", { name: "Search files" })).toHaveCount(0);
    await expect(tabRow.getByLabel("File path README.md")).toHaveCount(0);
    await expect(workspace.getByRole("button", { name: /Navigate (back|forward)/i })).toHaveCount(0);
    const [field, label, body, tabs] = await Promise.all([
      search.boundingBox(),
      path.boundingBox(),
      editor.boundingBox(),
      tabRow.boundingBox(),
    ]);
    expect(field!.x + field!.width).toBeLessThanOrEqual(body!.x);
    expect(label!.x).toBeGreaterThanOrEqual(body!.x);
    expect(label!.y).toBeGreaterThanOrEqual(tabs!.y + tabs!.height);
    expect(Math.abs(label!.y + label!.height / 2 - field!.y - field!.height / 2)).toBeLessThan(2);
    await links.click();
    const menu = page.getByRole("dialog", { name: "Related resources" });
    await expect(menu).toBeVisible();
    await expect(menu.getByRole("option").first()).toBeInViewport();
    await expect(page.getByRole("separator", { name: "Resize Related resources" })).toHaveCount(0);
    await expect(search).toBeVisible();
    await expect(editor).toBeVisible();
    expect((await editor.boundingBox())!.width).toBe(body!.width);
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await openViewActions(page);
    await viewAction(page, "Rename workspace").click();
    const rename = page.getByRole("dialog");
    await expect(rename.getByRole("textbox", { name: "Name" })).toBeVisible();
    await rename.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(rename).toHaveCount(0);
    await expect(page).toHaveURL(/document=README.md/);
    await expectWorkspaceDocument(page, "README.md");
    await expect(editor.locator(".view-lines")).toContainText("Workspace files e2e");
    const writes = () => commands.filter((id) => id.includes(".view.file.file.save/")).length;
    const beforeWrites = writes();
    const before = readFileSync(join(worktreePath, "README.md"), "utf8");
    const text = "# Edited through Monaco\n\nSaved this existing file.\n";
    await editor.locator(".view-lines").click();
    await page.keyboard.insertText(text);
    await expect(page.getByLabel("Unsaved changes", { exact: true })).toBeVisible();
    expect(readFileSync(join(worktreePath, "README.md"), "utf8")).toBe(before);
    expect(writes()).toBe(beforeWrites);
    await page.keyboard.press("ControlOrMeta+s");
    await expect.poll(() => readFileSync(join(worktreePath, "README.md"), "utf8")).toContain(text);
    await changesTab.click();
    await viewer.getByPlaceholder("Search files").fill("README");
    await expect(viewer.getByRole("row", { name: /Edited through Monaco/ })).toBeVisible();
    await filesTab.click();
    await search.fill("LICENSE");
    await tree.getByRole("option", { name: "LICENSE", exact: true }).click();
    await search.fill("");
    await exerciseWorkspaceFileOperations({ page, filesTree: tree, assets, worktreePath });
    expect(
      (
        await request.get(`${apiBase}/v1/workspaces/${workspaceId}/file?path=${encodeURIComponent("../README.md")}`)
      ).status(),
    ).toBe(400);
  } finally {
    if (workspaceId) await request.delete(`${apiBase}/v1/workspaces/${workspaceId}`);
    await request.delete(`${apiBase}/v1/projects/${project.id}`);
    rmSync(root, { recursive: true, force: true });
  }
});

test("Files opens the project folder without Changes and restores its document", async ({ page, request }) => {
  const root = createGitRepo("pstdio-default-files-", "Default workspace files e2e");
  mkdirSync(join(root, "tools/launch-demo"), { recursive: true });
  writeFileSync(join(root, "tools/launch-demo/SKILL.md"), "Demo instructions");
  writeFileSync(join(root, "demo-settings.ts"), "");
  const response = await request.post(`${apiBase}/v1/projects`, {
    data: folderProjectInput({ name: "Project Files" }, root),
  });
  expect(response.ok()).toBe(true);
  const project = await response.json();
  try {
    await prepareDashboard(page, project.id);
    await page.goto(`/projects/${project.id}`);
    await page.getByRole("option", { name: "Files", exact: true }).click();
    const search = page.getByRole("textbox", { name: "Search files" });
    // A duplicated child row can overlap other results and block clicks after expansion.
    const files = page.getByRole("region", { name: "Files", exact: true });
    await page.getByRole("button", { name: "Search files" }).click();
    await search.fill("Demo");
    const demo = files.locator('[data-tree-list-node-id="tools/launch-demo"]');
    const skill = files.locator('[data-tree-list-node-id="tools/launch-demo/SKILL.md"]');
    await expect(demo).toBeVisible();
    await expect(files.locator('[data-tree-list-node-id="demo-settings.ts"]')).toBeVisible();
    await expect(skill).toHaveCount(0);
    await demo.click();
    await expect(skill).toBeVisible();
    await skill.click();
    await expectWorkspaceDocument(page, "tools/launch-demo/SKILL.md");
    const toggle = page
      .locator('[data-workbench-panel="main"] header')
      .getByRole("button", { name: /^(Open|Close) Files$/ });
    await expect(toggle).toHaveAccessibleName("Close Files");
    expect((await toggle.boundingBox())!.width).toBeLessThanOrEqual(24);
    const path = page.getByLabel("File path tools/launch-demo/SKILL.md", { exact: true });
    const row = page.locator("header").filter({ has: search });
    await expect(row.getByRole("button", { name: "Close Files" })).toBeVisible();
    await expect(row.getByRole("textbox", { name: "Search files" })).toBeVisible();
    await expect(row.getByRole("button", { name: /Navigate (back|forward)/i })).toHaveCount(0);
    const content = page.locator("header").filter({ has: path });
    const icon = content.locator('svg, span[aria-hidden="true"]').first();
    await expect(icon).toBeVisible();
    expect((await icon.boundingBox())!.height).toBeLessThanOrEqual(12);
    const separator = page.getByRole("separator", { name: "Resize Files", exact: true });
    const editor = page.locator(".monaco-editor").filter({ visible: true });
    const checkAlignment = async () => {
      const width = Number(await separator.getAttribute("aria-valuenow"));
      const [treeHeader, fileHeader, body] = await Promise.all([
        row.boundingBox(),
        content.boundingBox(),
        editor.boundingBox(),
      ]);
      expect(Math.abs(treeHeader!.width - width)).toBeLessThan(1);
      expect(Math.abs(treeHeader!.y - fileHeader!.y)).toBeLessThan(2);
      expect(Math.abs(fileHeader!.x - body!.x)).toBeLessThan(2);
      expect(Math.abs(fileHeader!.y + fileHeader!.height - body!.y)).toBeLessThan(2);
      expect(treeHeader!.x + treeHeader!.width).toBeLessThanOrEqual(fileHeader!.x);
    };
    await expect(checkAlignment).toPass({ timeout: 5000 });
    const before = await separator.getAttribute("aria-valuenow");
    await separator.press("ArrowRight");
    await expect(separator).not.toHaveAttribute("aria-valuenow", before!);
    // The accessible size updates before the two panes finish animating to that width.
    await expect(checkAlignment).toPass({ timeout: 5000 });
    await toggle.click();
    await expect(files).toBeHidden();
    await expect(content.getByRole("button", { name: "Open Files" })).toBeVisible();
    await expect(path).toBeVisible();
    await toggle.click();
    await expect(files).toBeVisible();
    if (!(await search.isVisible())) await row.getByRole("button", { name: "Search files" }).click();
    await search.fill("README");
    await page
      .getByRole("region", { name: "Files", exact: true })
      .locator('[data-tree-list-node-id="README.md"]')
      .click();
    await expect(page.getByRole("tab", { name: "Changes", exact: true })).toHaveCount(0);
    await expectWorkspaceDocument(page, "README.md");
    const original = readFileSync(join(root, "README.md"), "utf8");
    const text = "# Edited in the project folder\n";
    await editor.locator(".view-lines").click();
    await page.keyboard.insertText(text);
    await expect(page.getByLabel("Unsaved changes", { exact: true })).toBeVisible();
    expect(readFileSync(join(root, "README.md"), "utf8")).toBe(original);
    await page.keyboard.press("ControlOrMeta+s");
    await expect.poll(() => readFileSync(join(root, "README.md"), "utf8")).toContain(text);
    await page.reload();
    await expect(editor.locator(".view-lines")).toContainText("Edited in the project folder");
    await expect(page).toHaveURL(/document=README.md/);

    if (await search.isVisible()) await search.press("Escape");
    await files.getByText("Files", { exact: true }).hover();
    await files.getByRole("button", { name: "New folder", exact: true }).click();
    const folder = files.getByRole("textbox", { name: "Folder name", exact: true });
    await expect(folder).toBeFocused();
    await folder.fill("docs");
    await folder.press("Enter");
    const docs = files.getByRole("option", { name: "docs", exact: true });
    await expect(docs).toHaveAttribute("aria-expanded", "false");
    await docs.click({ button: "right" });
    await page.getByRole("menuitem", { name: "New file", exact: true }).click();
    const file = files.getByRole("textbox", { name: "File name", exact: true });
    await expect(file).toBeFocused();
    await file.fill("README.md");
    await file.press("Enter");
    await expectWorkspaceDocument(page, "docs/README.md");
    expect(existsSync(join(root, "docs/README.md"))).toBe(true);
    await expect(files.locator('[data-tree-list-node-id="docs/README.md"]')).toBeVisible();
  } finally {
    await request.delete(`${apiBase}/v1/projects/${project.id}`);
    rmSync(root, { recursive: true, force: true });
  }
});
