import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { folderProjectInput } from "../helpers/folder-project";
import { expect, test } from "../scripts/session-test";
import { uiOrigin as apiBase } from "../ui-server";
import { isSessionUrl, openSessionSidePanel } from "./helpers/resource-actions";
import { prepareDashboard } from "./helpers/workspace-files";
import { createGitRepo } from "./helpers/workspace-session-attempt";

test("opens chat workspace files and restores selected documents through history and reload", async ({
  page,
  request,
}) => {
  const root = createGitRepo("pstdio-chat-links-", "Workspace README\n");
  mkdirSync(join(root, "src", "nested"), { recursive: true });
  mkdirSync(join(root, ".pstdio", "extension-storage", "pstdio.planner", "tickets", "PS-105"), {
    recursive: true,
  });
  writeFileSync(
    join(root, ".pstdio", "extension-storage", "pstdio.planner", "tickets", "PS-105", "ticket.md"),
    "Exact workspace draft bytes\n",
  );
  writeFileSync(
    join(root, "src", "nested", "app.ts"),
    "export const chatLinkedFile = true;\nexport const secondLine = 2;\n",
  );
  const created = await request.post(`${apiBase}/v1/projects`, {
    data: folderProjectInput({ name: "Chat file links", agents: ["pstdio.workbench-fixture.harness.fake"] }, root),
  });
  expect(created.ok()).toBe(true);
  const project = await created.json();
  try {
    const workspaces = (await (await request.get(`${apiBase}/v1/projects/${project.id}/workspaces`)).json()).items;
    const response = await request.post(`${apiBase}/v1/sessions`, {
      data: {
        project_id: project.id,
        workspace_id: workspaces[0].id,
        title: "Chat link review",
        prompt:
          "Inspect [Source](src/nested/app.ts:2) and [README](README.md). Also `src/nested/app.ts`, not `origin/main` or github.com, and [Draft](.pstdio/extension-storage/pstdio.planner/tickets/PS-105/ticket.md).\n\n| Ref |\n| --- |\n| `origin/main` |",
        agent: "pstdio.workbench-fixture.harness.fake",
      },
    });
    expect(response.ok()).toBe(true);
    const session = await response.json();
    await prepareDashboard(page, project.id);
    const resource = `pstdio://extension-resource/session/${session.id}`;
    // `origin/main` is checked by listing the folder `origin`; wait for that answer before asserting.
    const guessChecked = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return url.pathname.endsWith("/files") && url.searchParams.get("path") === "origin";
    });
    await page.goto(`/projects/${project.id}/session?resource=${encodeURIComponent(resource)}`);
    const source = page.getByRole("link", { name: "Source", exact: true }).last();
    await expect(source).toBeVisible();
    await expect(source).toHaveAttribute("href", /document=src%2Fnested%2Fapp.ts/);
    const sourceHref = await source.getAttribute("href");
    expect(sourceHref).toContain("document=src%2Fnested%2Fapp.ts");
    await expect(page.getByRole("link", { name: "src/nested/app.ts", exact: true }).last()).toBeVisible();
    await guessChecked;
    for (const text of ["origin/main", "github.com"])
      await expect(page.getByRole("link", { name: text, exact: true })).toHaveCount(0);
    const copiedHtml = await page.evaluate(() => {
      const message = [...document.querySelectorAll('[data-rich-message="true"] [contenteditable]')].findLast(
        (element) => element.textContent?.includes("Inspect Source"),
      )!;
      let html = "";
      window.addEventListener("copy", (event) => (html = event.clipboardData?.getData("text/html") ?? ""), {
        once: true,
      });
      window.getSelection()!.selectAllChildren(message);
      document.execCommand("copy");
      window.getSelection()!.removeAllRanges();
      return html;
    });
    expect(copiedHtml).toContain("<code>src/nested/app.ts</code>");
    // Workspace file links preview beside the conversation and keep it in Main.
    const side = page.locator('[data-workbench-panel="side"]');
    const main = page.locator('[data-workbench-panel="main"]');
    const sideTree = side.locator('[data-view-panel="file-tree"]').filter({ visible: true });
    // The preview's Files panel reveals and selects the previewed document.
    const expectSideTreeSelection = async (name: string) => {
      await side.getByRole("button", { name: "Open Files", exact: true }).click();
      await expect(sideTree.getByRole("option", { name, exact: true })).toHaveAttribute("aria-selected", "true");
    };
    await source.focus();
    await expect(source).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(side.locator(".monaco-editor .view-lines")).toContainText("chatLinkedFile");
    await expect(page).toHaveURL(isSessionUrl(project.id, session.id));
    await expectSideTreeSelection("app.ts");
    await page.reload();
    await expect(side.locator(".monaco-editor .view-lines")).toContainText("chatLinkedFile");
    await expectSideTreeSelection("app.ts");
    // A row in the preview's Files panel opens beside the conversation as well.
    await sideTree.getByRole("option", { name: "README.md", exact: true }).click();
    await expect(side.locator(".monaco-editor .view-lines:visible")).toContainText(/Workspace\s+README/);
    await expect(page).toHaveURL(isSessionUrl(project.id, session.id));
    await expectSideTreeSelection("README.md");
    await expect(page.getByRole("link", { name: "README", exact: true }).last()).toBeVisible();
    await page.getByRole("link", { name: "README", exact: true }).last().click();
    await expect(side.locator(".monaco-editor .view-lines:visible")).toContainText(/Workspace\s+README/);
    await expectSideTreeSelection("README.md");
    // The link's own page URL opens the document in Main, survives reload, and history returns to the conversation.
    await page.goto(sourceHref!);
    await expect(main.locator(".monaco-editor .view-lines")).toContainText("secondLine");
    await expect(page.getByRole("option").filter({ hasText: "app.ts" }).first()).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await page.reload();
    await expect(main.locator(".monaco-editor .view-lines")).toContainText("secondLine");
    await page.goBack();
    const draft = page.getByRole("link", { name: "Draft", exact: true }).last();
    await expect(draft).toBeVisible();
    // The draft's page URL opens it in Main; the link itself previews it beside the conversation.
    await page.goto((await draft.getAttribute("href"))!);
    await expect(main.locator(".monaco-editor .view-lines:visible")).toContainText(/Exact\s+workspace\s+draft\s+bytes/);
    await expect(page).toHaveURL(
      /document=.pstdio%2Fextension-storage%2Fpstdio.planner%2Ftickets%2FPS-105%2Fticket.md/,
    );
    await page.goBack();
    await draft.click();
    await expect(side.locator(".monaco-editor .view-lines:visible")).toContainText(/Exact\s+workspace\s+draft\s+bytes/);
  } finally {
    await request.delete(`${apiBase}/v1/projects/${project.id}`);
    rmSync(root, { recursive: true, force: true });
  }
});

test("retains Side chat and the editor draft during repeated file-position navigation", async ({ page, request }) => {
  const root = createGitRepo("pstdio-chat-retention-", "Workspace README");
  mkdirSync(join(root, "src"), { recursive: true });
  writeFileSync(join(root, "src", "app.ts"), "export const firstLine = 1;\nexport const secondLine = 2;\n");
  const project = await (
    await request.post(`${apiBase}/v1/projects`, { data: folderProjectInput({ name: "Retained chat" }, root) })
  ).json();
  try {
    const [workspace] = (await (await request.get(`${apiBase}/v1/projects/${project.id}/workspaces`)).json()).items;
    const session = await (
      await request.post(`${apiBase}/v1/sessions`, {
        data: {
          project_id: project.id,
          workspace_id: workspace.id,
          title: "Retained conversation",
          prompt: `[First](src/app.ts:1) and [Second](src/app.ts:2). [Missing](missing.ts) and [Invalid page](${apiBase}/projects/${project.id}/unknown)\n\n| Link |\n| --- |\n| [Invalid table](${apiBase}/projects/${project.id}/unknown) |`,
          agent: "pstdio.workbench-fixture.harness.fake",
        },
      })
    ).json();
    await prepareDashboard(page, project.id);
    // The Side toggle appears only once a provider offers a tab, so open the Side shell first and
    // reload to restore it before the catalog arrives.
    await page.goto(`/projects/${project.id}`);
    await page.getByRole("button", { name: "Show Side Panel", exact: true }).click();
    await expect(page.getByTestId("workbench-side-panel-attached")).toBeVisible();
    // Establish the subject after the real provider catalog reaches an already-open generic Side shell.
    const catalog = Promise.withResolvers<void>();
    await page.route(`**/v1/projects/${project.id}/extensions/ui`, async (route) => {
      await catalog.promise;
      await route.continue();
    });
    const opening: Promise<unknown>[] = [];
    try {
      await page.reload();
      opening.push(
        openSessionSidePanel(page, session.title),
        expect(page.getByRole("separator", { name: "Resize Side Panel", exact: true }))
          .toBeVisible()
          .finally(() => catalog.resolve()),
      );
      await Promise.all(opening);
    } finally {
      catalog.resolve();
      await Promise.allSettled(opening);
    }
    const side = page.getByTestId("workbench-side-panel-attached");
    const conversation = side.getByRole("tab", { name: session.title, exact: true });
    const mainUrl = page.url();
    const composer = side.locator('[data-testid="content-editable"][contenteditable="true"]').last();
    await composer.fill("Keep this reply draft");
    const composerNode = await composer.elementHandle();
    const first = side.getByRole("link", { name: "First", exact: true }).last();
    await expect(first).toHaveAttribute("href", /document=src%2Fapp.ts/);
    const newTabPromise = page.context().waitForEvent("page");
    await first.click({ modifiers: ["ControlOrMeta"] });
    const newTab = await newTabPromise;
    await expect(newTab).toHaveURL(/document=src%2Fapp\.ts/);
    expect(page.url()).not.toContain("document=");
    await newTab.close();
    await side.getByRole("link", { name: "Second", exact: true }).last().click();
    const editor = side.locator(".monaco-editor:visible");
    await expect(editor).toContainText("secondLine");
    const editorNode = await editor.elementHandle();
    await expect(composer).toHaveText("Keep this reply draft");
    await page.route(`**/v1/workspaces/${workspace.id}/file?*`, async (route) => {
      if (route.request().method() === "PUT")
        await route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({ error: "Save held for draft review" }),
        });
      else await route.continue();
    });
    await editor.locator(".view-lines").click();
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.insertText("// retainedDraft");
    await expect(editor).toContainText("retainedDraft");
    await conversation.click();
    await expect(composer).toHaveText("Keep this reply draft");
    await first.click();
    await expect(page).toHaveURL(mainUrl);
    await expect(editor.locator(".line-numbers.active-line-number")).toHaveText("1");
    await expect(editor).toContainText("retainedDraft");
    expect(await editor.evaluate((node, original) => node === original, editorNode)).toBe(true);
    await conversation.click();
    await first.click();
    await expect(editor).toContainText("retainedDraft");
    await conversation.click();
    await page.getByRole("button", { name: "Hide Side Panel", exact: true }).click();
    await page.getByRole("button", { name: "Show Side Panel", exact: true }).click();
    await page.getByRole("button", { name: "Float Side Panel", exact: true }).click();
    const floating = page.getByTestId("workbench-side-panel-floating");
    await expect(floating.locator('[data-testid="content-editable"][contenteditable="true"]').last()).toHaveText(
      "Keep this reply draft",
    );
    expect(await composerNode!.evaluate((node) => node.isConnected)).toBe(true);
    await floating.getByRole("link", { name: "Missing", exact: true }).last().click();
    await expect(page.getByText(/not found/i).first()).toBeVisible();
    await floating.getByRole("tab", { name: session.title, exact: true }).click();
    await expect(floating.getByRole("link", { name: "First", exact: true }).last()).toBeVisible();
    const beforeInvalidPage = page.url();
    await floating.getByRole("button", { name: "Invalid page", exact: true }).last().click();
    await expect(page.getByText(/unavailable in the conversation project/)).toBeVisible();
    expect(page.url()).toBe(beforeInvalidPage);
    await floating.getByRole("button", { name: "Invalid table", exact: true }).last().click();
    await expect(page.getByText(/unavailable in the conversation project/)).toBeVisible();
    expect(page.url()).toBe(beforeInvalidPage);
    await expect(floating.locator('[data-testid="content-editable"][contenteditable="true"]').last()).toHaveText(
      "Keep this reply draft",
    );
    await page.unroute(`**/v1/workspaces/${workspace.id}/file?*`);
  } finally {
    await request.delete(`${apiBase}/v1/projects/${project.id}`);
    rmSync(root, { recursive: true, force: true });
  }
});

test("opens a same-origin canonical document in another project and returns to its source conversation", async ({
  page,
  request,
}) => {
  const roots = [
    createGitRepo("pstdio-chat-project-a-", "Source project"),
    createGitRepo("pstdio-chat-project-b-", "Destination project"),
  ];
  const projects: { id: string }[] = [];
  const failures: unknown[] = [];
  try {
    const created = await Promise.allSettled(
      roots.map(async (root, index) => {
        const response = await request.post(`${apiBase}/v1/projects`, {
          data: folderProjectInput({ name: `Chat project ${index}` }, root),
        });
        expect(response.ok()).toBe(true);
        return (await response.json()) as { id: string };
      }),
    );
    const creationFailures: unknown[] = [];
    for (const result of created) {
      if (result.status === "fulfilled") projects.push(result.value);
      else creationFailures.push(result.reason);
    }
    if (creationFailures.length) throw new AggregateError(creationFailures, "Cross-project fixture creation failed");
    const [source, destination] = projects;
    const [workspace] = (await (await request.get(`${apiBase}/v1/projects/${destination!.id}/workspaces`)).json())
      .items;
    const destinationHref = `/projects/${destination!.id}/extensions/pstdio.workspaces/files?resource=${encodeURIComponent(`pstdio://extension-resource/workspace/${workspace.id}`)}&document=README.md`;
    const session = await (
      await request.post(`${apiBase}/v1/sessions`, {
        data: {
          project_id: source!.id,
          title: "Cross-project conversation",
          prompt: `[Other project](${apiBase}${destinationHref}) and [Source file](README.md)`,
          agent: "pstdio.workbench-fixture.harness.fake",
        },
      })
    ).json();
    await prepareDashboard(page, source!.id);
    const sessionUrl = `/projects/${source!.id}/session?resource=${encodeURIComponent(`pstdio://extension-resource/session/${session.id}`)}`;
    await page.goto(sessionUrl);
    const link = page.getByRole("link", { name: "Other project", exact: true }).last();
    await expect(link).toHaveAttribute("href", destinationHref);
    await link.click();
    await expect(page.locator(".monaco-editor .view-lines:visible")).toContainText(/Destination\s+project/);
    await expect(page).toHaveURL(new RegExp(`/projects/${destination!.id}/extensions/pstdio.workspaces/files`));
    await page.goBack();
    await expect(page.getByRole("link", { name: "Source file", exact: true }).last()).toBeVisible();
    await page.getByRole("link", { name: "Source file", exact: true }).last().click();
    // Intended since #2252: a source file in the same project previews in Side, and its conversation stays in Main.
    const sidePreview = page.locator('[data-workbench-panel="side"] .monaco-editor .view-lines:visible');
    const conversation = page
      .locator('[data-workbench-panel="main"]')
      .getByRole("link", { name: "Other project", exact: true })
      .last();
    const expectSourcePreview = async () => {
      await expect(sidePreview).toContainText(/Source\s+project/);
      await expect(page).toHaveURL(isSessionUrl(source!.id, session.id));
      await expect(conversation).toBeVisible();
    };
    await expectSourcePreview();
    // The preview survives a reload beside the same conversation.
    await page.reload();
    await expectSourcePreview();
  } catch (error) {
    failures.push(error);
  } finally {
    const removed = await Promise.allSettled(
      projects.map((project) => request.delete(`${apiBase}/v1/projects/${project.id}`)),
    );
    for (const result of removed) if (result.status === "rejected") failures.push(result.reason);
    for (const root of roots) {
      try {
        rmSync(root, { recursive: true, force: true });
      } catch (error) {
        failures.push(error);
      }
    }
  }
  if (failures.length === 1) throw failures[0];
  if (failures.length) throw new AggregateError(failures, "Cross-project navigation or cleanup failed");
});
