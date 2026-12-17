import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { folderProjectInput } from "../helpers/folder-project";
import { nativePublicTextEditor, verifyNativePublicTextEditor } from "../helpers/verify-public-text-editor";
import { type APIRequestContext, expect, test } from "../scripts/session-test";
import { uiOrigin } from "../ui-server";

// Project preparation, document projection and retained navigation share this allowance.
test.setTimeout(120_000);

// Notes open as single-resource pages: the breadcrumb names the open note and Main shows no tabs.
const expectOpenNote = async (page: import("@playwright/test").Page, title: string) => {
  const breadcrumb = page.getByRole("navigation", { name: "breadcrumb" });
  await expect(breadcrumb.getByRole("link", { name: title, exact: true })).toBeVisible();
  await expect(nativePublicTextEditor(page)).toBeVisible();
  await expect(page.locator('[data-workbench-tab-tray="main"]')).toHaveCount(0);
};

const executeNoteCommand = async (
  request: APIRequestContext,
  projectId: string,
  command: string,
  params: Record<string, string>,
) => {
  const response = await request.post(
    `${uiOrigin}/v1/projects/${projectId}/extensions/commands/pstdio.notes.command.notes.${command}/execute`,
    { data: { params, source: "api" } },
  );
  expect(response.ok()).toBe(true);
  const body = await response.json();
  expect(body.outcome.status).toBe("success");
  return body.outcome.value as { id: string; title: string };
};

const returnToNoteWithLateCaretReply = async (
  page: import("@playwright/test").Page,
  projectId: string,
  home: import("@playwright/test").Locator,
  note: import("@playwright/test").Locator,
) => {
  const textRoute = `**/v1/projects/${projectId}/text-editing`;
  const caretReceived = Promise.withResolvers<string>();
  const releaseCaret = Promise.withResolvers<void>();
  const reopening = Promise.withResolvers<void>();
  const releaseOpen = Promise.withResolvers<void>();
  let holdingCaret = false;
  await page.route(`${textRoute}/request`, async (route) => {
    const { token, request } = route.request().postDataJSON();
    if (request.operation !== "presence" || holdingCaret) return route.fallback();
    holdingCaret = true;
    const response = await route.fetch();
    expect((await response.json()).ok).toBe(true);
    caretReceived.resolve(token);
    await releaseCaret.promise;
    await route.fulfill({ response });
  });
  try {
    const editor = nativePublicTextEditor(page);
    await editor.click();
    await editor.press("ArrowLeft");
    const token = await caretReceived.promise;
    const disconnected = page.waitForResponse(
      (response) =>
        response.url().endsWith("/text-editing/disconnect") && response.request().postDataJSON().token === token,
    );
    await home.click();
    await disconnected;
    await page.route(
      `${textRoute}/open`,
      async (route) => {
        reopening.resolve();
        await releaseOpen.promise;
        await route.fallback();
      },
      { times: 1 },
    );
    await note.click();
    await reopening.promise;
    const lateReply = page.waitForResponse(
      (response) =>
        response.url().endsWith("/text-editing/request") && response.request().postDataJSON().token === token,
    );
    releaseCaret.resolve();
    await (await lateReply).finished();
    // Let the renderer process the old receipt while the new admission stays held.
    await page.evaluate(
      () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
    );
    await expect(
      page.getByRole("region", { name: "Main", exact: true }).getByRole("button", { name: "Retry", exact: true }),
    ).toHaveCount(0);
  } finally {
    releaseCaret.resolve();
    releaseOpen.resolve();
    await page.unroute(`${textRoute}/request`);
  }
};

test("opens notes in the project Sidenav tree and follows the active note through navigation and deletion", async ({
  page,
  request,
}) => {
  const repoRoot = mkdtempSync(join(tmpdir(), "pstdio-notes-navigation-"));
  const response = await request.post(`${uiOrigin}/v1/projects`, {
    data: folderProjectInput({ name: "Notes navigation" }, repoRoot),
  });
  expect(response.ok()).toBe(true);
  const project = (await response.json()) as { id: string };
  try {
    await expect
      .poll(async () => {
        const response = await request.get(`${uiOrigin}/v1/projects/${project.id}/extensions/ui`);
        const metadata = await response.json();
        return metadata.views?.some((view: { id: string }) => view.id === "pstdio.notes.view.note-editor");
      })
      .toBe(true);
    const first = await executeNoteCommand(request, project.id, "create", { title: "First note" });
    const second = await executeNoteCommand(request, project.id, "create", { title: "Second note" });
    for (const note of [first, second]) {
      const path = join(repoRoot, ".pstdio/extension-storage/pstdio.notes/documents", note.id, "content.md");
      writeFileSync(path, `${readFileSync(path, "utf8")}\n${note.title} body`);
    }
    await page.addInitScript((projectId: string) => {
      localStorage.setItem("onboarding-complete", "true");
      localStorage.setItem("dashboard-wb2:selected-project:global", projectId);
      localStorage.setItem("selected-agent", "pstdio.workbench-fixture.harness.fake");
    }, project.id);
    await page.goto(`/projects/${project.id}/extensions/pstdio.planner/tickets`);
    const sidebar = page.locator('[data-workbench-region="sidenav"]');
    const firstRow = sidebar.getByRole("option", { name: first.title, exact: true });
    const secondRow = sidebar.getByRole("option", { name: second.title, exact: true });
    await expect(firstRow).toHaveCount(0);
    await sidebar.getByRole("option", { name: "Notes", exact: true }).click();
    // Notes stay nested in the same project navigation, and expanding them keeps the open page.
    await expect(firstRow).toHaveAttribute("aria-level", "2");
    await expect(page).toHaveURL(/\/extensions\/pstdio\.planner\/tickets$/);
    await expect(sidebar.getByRole("option", { name: "Tickets", exact: true })).toBeVisible();
    await firstRow.click();
    await expect(firstRow).toHaveAttribute("aria-selected", "true");
    await expectOpenNote(page, first.title);
    await verifyNativePublicTextEditor(page, `${first.title} body`);
    // Opening content must not queue another read of every note in the project.
    const noteListReads: string[] = [];
    page.on("request", (request) => {
      if (request.url().includes("pstdio.notes.view.note-list.tree.body/execute")) noteListReads.push(request.url());
    });
    await secondRow.click();
    await expect(secondRow).toHaveAttribute("aria-selected", "true");
    await verifyNativePublicTextEditor(page, `${second.title} body`);
    expect(noteListReads).toEqual([]);
    await page.getByRole("button", { name: "Navigate back", exact: true }).click();
    await expectOpenNote(page, first.title);
    await expect(firstRow).toHaveAttribute("aria-selected", "true");
    await expect(secondRow).toHaveAttribute("aria-selected", "false");

    await secondRow.click();
    await expect(secondRow).toHaveAttribute("aria-selected", "true");
    await executeNoteCommand(request, project.id, "delete", { noteId: second.id });
    await expect(secondRow).toHaveCount(0);
    // Deleting the open note returns to its Notes page, which selects no note and still offers a new one.
    await expect(page).toHaveURL(/\/extensions\/pstdio\.notes\/notes(?:\?.*)?$/);
    await expect(firstRow).toHaveAttribute("aria-selected", "false");
    const pageActions = page
      .locator('[data-workbench-panel-header="main"]')
      .getByRole("button", { name: "Page actions", exact: true });
    await pageActions.click();
    await page.getByRole("menuitem", { name: "New note", exact: true }).click();
    const form = page.getByRole("dialog", { name: "New note", exact: true });
    await form.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(pageActions).toBeFocused();
    await pageActions.click();
    await page.getByRole("menuitem", { name: "New note", exact: true }).click();
    await form.getByRole("textbox", { name: "Title", exact: true }).fill("Page action note");
    await form.getByRole("button", { name: "Run", exact: true }).click();
    await expectOpenNote(page, "Page action note");
    await expect(nativePublicTextEditor(page)).toBeFocused();

    const notes = sidebar.getByRole("option", { name: "Notes", exact: true });
    await notes.click({ button: "right" });
    await page.getByRole("menuitem", { name: "New folder", exact: true }).click();
    const folderName = sidebar.getByRole("textbox", { name: "Folder name", exact: true });
    await expect(folderName).toBeFocused();
    await folderName.press("Enter");
    const folderError = page.getByRole("alert").filter({ hasText: "Folder name is required" });
    await expect(folderError).toBeVisible();
    await expect(folderName).toHaveAccessibleDescription("Folder name is required");
    await expect(folderName).toBeFocused();
    await folderName.press("Tab");
    const dismissError = page.getByRole("button", { name: "Dismiss error" });
    await expect(dismissError).toBeFocused();
    await dismissError.press("Enter");
    await expect(folderName).toBeFocused();
    await expect(folderError).toHaveCount(0);
    await folderName.press("Enter");
    await expect(folderError).toBeVisible();
    await dismissError.click();
    await expect(folderName).toBeFocused();
    await expect(folderError).toHaveCount(0);
    await folderName.press("Enter");
    await expect(folderError).toBeVisible();
    await folderName.press("Escape");
    await expect(folderName).toHaveCount(0);
    await expect(notes).toBeFocused();

    await notes.click({ button: "right" });
    await page.getByRole("menuitem", { name: "New folder", exact: true }).click();
    await folderName.fill("Discarded folder");
    await folderName.press("Escape");
    await expect(folderName).toHaveCount(0);
    await expect(sidebar.getByRole("option", { name: "Discarded folder", exact: true })).toHaveCount(0);

    await notes.click({ button: "right" });
    await page.getByRole("menuitem", { name: "New folder", exact: true }).click();
    await folderName.fill("Drafts");
    await folderName.press("Enter");
    const drafts = sidebar.getByRole("option", { name: "Drafts", exact: true });
    await expect(notes).toBeFocused();
    await drafts.click({ button: "right" });
    await page.getByRole("menuitem", { name: "Rename folder", exact: true }).click();
    await expect(folderName).toHaveValue("Drafts");
    await folderName.fill("Ideas");
    await folderName.press("Enter");
    const ideas = sidebar.getByRole("option", { name: "Ideas", exact: true });
    await expect(ideas).toHaveAttribute("aria-expanded", "false");
    await ideas.click({ button: "right" });
    await page.getByRole("menuitem", { name: "New note", exact: true }).click();
    const noteTitle = sidebar.getByRole("textbox", { name: "Title", exact: true });
    await expect(noteTitle).toBeFocused();
    // Enter first confirms an input method candidate, then saves the finished title.
    await noteTitle.fill("アイデア");
    const compositionKeysAccepted = await noteTitle.evaluate((input) =>
      [
        { key: "Enter", isComposing: true },
        { key: "Enter", keyCode: 229 },
        { key: "Escape", isComposing: true },
      ].every((key) => input.dispatchEvent(new KeyboardEvent("keydown", { ...key, bubbles: true, cancelable: true }))),
    );
    expect(compositionKeysAccepted).toBe(true);
    await expect(noteTitle).toBeFocused();
    await noteTitle.fill("Ideas checklist");
    await noteTitle.press("Enter");
    await expectOpenNote(page, "Ideas checklist");
    await expect(sidebar.getByRole("option", { name: "Ideas checklist", exact: true })).toHaveAttribute(
      "aria-level",
      "3",
    );
  } finally {
    await request.delete(`${uiOrigin}/v1/projects/${project.id}`);
    rmSync(repoRoot, { recursive: true, force: true });
  }
});

test("Retry reconnects a note after its text session was closed", async ({ page, request }) => {
  const repoRoot = mkdtempSync(join(tmpdir(), "pstdio-note-reconnect-"));
  const response = await request.post(`${uiOrigin}/v1/projects`, {
    data: folderProjectInput({ name: "Notes reconnect" }, repoRoot),
  });
  expect(response.ok()).toBe(true);
  const project = (await response.json()) as { id: string };
  try {
    const note = await executeNoteCommand(request, project.id, "create", { title: "Reconnect note" });
    const notePath = join(repoRoot, ".pstdio/extension-storage/pstdio.notes/documents", note.id, "content.md");
    writeFileSync(notePath, `${readFileSync(notePath, "utf8")}\nOriginal text`);
    await page.addInitScript((projectId: string) => {
      if (window.top !== window) return;
      localStorage.setItem("onboarding-complete", "true");
      localStorage.setItem("dashboard-wb2:selected-project:global", projectId);
    }, project.id);
    const params = new URLSearchParams({
      resource: `pstdio://extension-resource/note/${note.id}?extensionId=pstdio.notes&projectId=${project.id}`,
    });
    await page.goto(`/projects/${project.id}/extensions/pstdio.notes/notes/note?${params}`);
    const editor = await verifyNativePublicTextEditor(page, "Original text");

    let disposedToken: string | undefined;
    const message = "This text connection was disposed";
    await page.route(`**/v1/projects/${project.id}/text-editing/request`, (route) => {
      const { token, request } = route.request().postDataJSON();
      if (request.operation === "presence") disposedToken ??= token;
      if (token !== disposedToken) return route.fallback();
      return route.fulfill({ json: { ok: false, error: { code: "session_closed", message, retryable: false } } });
    });
    await editor.click();
    await editor.press("ArrowRight");
    await expect(page.getByText(message, { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Retry", exact: true }).click();
    await expect(page.getByText(message, { exact: true })).toBeHidden();
    await verifyNativePublicTextEditor(page, "Original text");
    await editor.fill("Text saved after reconnecting");
    await expect.poll(() => readFileSync(notePath, "utf8")).toContain("Text saved after reconnecting");
  } finally {
    await request.delete(`${uiOrigin}/v1/projects/${project.id}`);
    rmSync(repoRoot, { recursive: true, force: true });
  }
});

test("keeps note titles independent of the body and renames them through the context menu", async ({
  page,
  request,
}) => {
  const repoRoot = mkdtempSync(join(tmpdir(), "pstdio-note-titles-"));
  const response = await request.post(`${uiOrigin}/v1/projects`, {
    data: folderProjectInput({ name: "Note titles" }, repoRoot),
  });
  expect(response.ok()).toBe(true);
  const project = (await response.json()) as { id: string };
  try {
    const note = await executeNoteCommand(request, project.id, "create", { title: "Original title" });
    await page.addInitScript((projectId: string) => {
      localStorage.setItem("onboarding-complete", "true");
      localStorage.setItem("dashboard-wb2:selected-project:global", projectId);
      localStorage.setItem("selected-agent", "pstdio.workbench-fixture.harness.fake");
    }, project.id);
    await page.goto(`/projects/${project.id}/extensions/pstdio.notes/notes`);
    const sidebar = page.locator('[data-workbench-region="sidenav"]');
    const row = sidebar.getByRole("option", { name: note.title, exact: true });
    await sidebar.getByRole("option", { name: "Notes", exact: true }).click();
    await row.click();
    const editor = nativePublicTextEditor(page);
    await expect(editor).toBeEmpty();
    let mountedEditor = await editor.elementHandle();
    const documentReads: string[] = [];
    page.on("request", (request) => {
      if (request.url().includes("pstdio.notes.view.note-editor.file.load/execute")) documentReads.push(request.url());
    });
    let body = "Body text with a different name";
    await editor.fill(body);
    await expect
      .poll(
        () =>
          readFileSync(`${repoRoot}/.pstdio/extension-storage/pstdio.notes/documents/${note.id}/content.md`, "utf8"),
        { timeout: 15_000 },
      )
      .toContain(body);
    await expect(row).toHaveAttribute("aria-selected", "true");
    await expectOpenNote(page, note.title);

    // Find belongs to this editor and leaves saved Markdown unchanged.
    await editor.press("ControlOrMeta+f");
    const find = page.getByRole("textbox", { name: "Find in document", exact: true });
    await expect(find).toBeFocused();
    await find.fill("different name");
    await expect(page.getByRole("search", { name: "Find in document" })).toContainText("1 of 1");
    await find.press("Shift+Enter");
    await expect(page.getByRole("search", { name: "Find in document" })).toContainText("1 of 1");
    await find.fill("no such passage");
    await expect(page.getByText("No matches", { exact: true })).toBeVisible();
    await find.press("Escape");
    await expect(editor).toBeFocused();
    await expect(editor).toHaveText(body);

    await editor.evaluate((element) => {
      const selection = document.getSelection()!;
      const text = document.createTreeWalker(element, NodeFilter.SHOW_TEXT).nextNode()!;
      const range = document.createRange();
      range.setStart(text, 0);
      range.setEnd(text, 9);
      selection.removeAllRanges();
      selection.addRange(range);
    });
    const toolbar = page.locator(".floating-text-format-toolbar.active");
    await expect(toolbar.getByRole("button", { name: "Bold", exact: true })).toBeVisible();
    await expect(toolbar.getByRole("button", { name: "Comment", exact: true })).toHaveCount(0);
    await expect(page.locator('[data-workbench-menu-id="pstdio.notes.view.note-editor:activity"]')).toHaveCount(0);

    // Critical: editing must not capture the host command-palette shortcut.
    await editor.press("ControlOrMeta+p");
    await expect(page.getByRole("dialog", { name: "Command palette" })).toBeVisible();
    await page.keyboard.press("Escape");

    // Critical: a delayed caret acknowledgement must not report a closed editor's failure on return.
    await returnToNoteWithLateCaretReply(
      page,
      project.id,
      sidebar.getByRole("option", { name: "Home", exact: true }),
      row,
    );
    await expect(editor).toHaveText(body);
    body += " after returning";
    await editor.fill(body);
    await expect
      .poll(
        () =>
          readFileSync(`${repoRoot}/.pstdio/extension-storage/pstdio.notes/documents/${note.id}/content.md`, "utf8"),
        { timeout: 15_000 },
      )
      .toContain(body);

    mountedEditor = await editor.elementHandle();
    documentReads.length = 0;

    await row.click({ button: "right" });
    await page.getByRole("menuitem", { name: "Rename note", exact: true }).click();
    const title = sidebar.getByRole("textbox", { name: "Title", exact: true });
    await expect(title).toHaveValue(note.title);
    await expect(title).toBeFocused();
    await title.press("Escape");
    await expect(row).toBeFocused();
    await row.click({ button: "right" });
    await page.getByRole("menuitem", { name: "Rename note", exact: true }).click();
    await title.fill("Renamed title");
    const renameRoute = "**/extensions/commands/pstdio.notes.command.notes.rename/execute";
    const releaseRename = Promise.withResolvers<void>();
    const heldRename = Promise.withResolvers<void>();
    const committedRename = Promise.withResolvers<void>();
    await page.route(
      renameRoute,
      async (route) => {
        heldRename.resolve();
        await releaseRename.promise;
        try {
          const saved = await route.fetch();
          expect((await saved.json()).outcome.ok).toBe(true);
          committedRename.resolve();
        } catch (error) {
          committedRename.reject(error);
        } finally {
          await route.abort();
        }
      },
      { times: 1 },
    );
    const renamed = sidebar.getByRole("option", { name: "Renamed title", exact: true });
    try {
      await title.press("Enter");
      await heldRename.promise;
      await expect(title).toHaveCount(0);
      await expect(renamed).toHaveAttribute("aria-selected", "true");
      await expect(renamed).toBeFocused();
      await expectOpenNote(page, "Renamed title");
      await renamed.click({ button: "right" });
      await page.getByRole("menuitem", { name: "Rename note", exact: true }).click();
      await expect(title).toHaveValue("Renamed title");
      await title.press("Escape");
    } finally {
      releaseRename.resolve();
    }
    await committedRename.promise;
    const activity = page.locator('[data-status-bar-item="workbench.system-activity"]');
    await activity.click();
    await page.getByRole("button", { name: "Review change", exact: true }).click();
    const recoveryDetails = page.getByRole("dialog", { name: "Recover changes" });
    const check = recoveryDetails.getByRole("button", { name: "Check again", exact: true });
    await expect(check).toBeVisible();
    const checkRoute = "**/extensions/commands/pstdio.notes.command.notes.check-title/execute";
    const releaseCheck = Promise.withResolvers<void>();
    await page.route(
      checkRoute,
      async (route) => {
        await releaseCheck.promise;
        await route.abort();
      },
      { times: 1 },
    );
    try {
      await check.click();
      await expect(recoveryDetails.getByText("Checking the result…", { exact: true })).toBeVisible();
      await expect(check).toHaveCount(0);
    } finally {
      releaseCheck.resolve();
    }
    await expect(check).toBeVisible();
    const readBack = page.waitForResponse(checkRoute);
    await check.click();
    expect((await (await readBack).json()).outcome).toMatchObject({ ok: true, value: { confirmed: true } });
    await expect(check).toHaveCount(0);
    await expect(recoveryDetails).toBeHidden();
    await expect(editor).toHaveText(body);
    expect(await mountedEditor!.evaluate((node) => node.isConnected)).toBe(true);
    expect(documentReads).toEqual([]);

    await page.reload();
    await expect(renamed).toHaveAttribute("aria-selected", "true");
    await expectOpenNote(page, "Renamed title");
    await expect(editor).toHaveText(body);
    documentReads.length = 0;
    const reloadedEditor = await editor.elementHandle();
    await executeNoteCommand(request, project.id, "rename", { noteId: note.id, title: "Renamed remotely" });
    await expect(sidebar.getByRole("option", { name: "Renamed remotely", exact: true })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expectOpenNote(page, "Renamed remotely");
    expect(await reloadedEditor!.evaluate((node) => node.isConnected)).toBe(true);
    expect(documentReads).toEqual([]);
  } finally {
    await request.delete(`${uiOrigin}/v1/projects/${project.id}`);
    rmSync(repoRoot, { recursive: true, force: true });
  }
});

test("keeps typing in the same editor when the first line names a new note", async ({ page, request }) => {
  const repoRoot = mkdtempSync(join(tmpdir(), "pstdio-note-auto-title-"));
  const response = await request.post(`${uiOrigin}/v1/projects`, {
    data: folderProjectInput({ name: "Automatic note title" }, repoRoot),
  });
  expect(response.ok()).toBe(true);
  const project = (await response.json()) as { id: string };
  const resolutionReady = Promise.withResolvers<void>();
  const releaseResolution = Promise.withResolvers<void>();
  const resolutionForwarded = Promise.withResolvers<void>();
  try {
    // Keep the real resolver result pending until typing begins, so access metadata
    // arriving later cannot rely on request timing to avoid a document reload.
    await page.route("**/extensions/commands/pstdio.notes.command.notes.resolve/execute", async (route) => {
      const resolved = await route.fetch();
      resolutionReady.resolve();
      await releaseResolution.promise;
      await route.fulfill({ response: resolved });
      resolutionForwarded.resolve();
    });
    await page.addInitScript(() => localStorage.setItem("onboarding-complete", "true"));
    await page.goto(`/projects/${project.id}/extensions/pstdio.notes/notes`);
    const sidebar = page.locator('[data-workbench-region="sidenav"]');
    await sidebar.getByRole("option", { name: "Notes", exact: true }).click();
    await sidebar.getByRole("button", { name: "New note", exact: true }).click();
    const editor = nativePublicTextEditor(page);
    await expect(editor).toBeEmpty({ timeout: 15_000 });
    await expect(editor).toBeFocused();
    await resolutionReady.promise;
    const mountedEditor = await editor.elementHandle();
    const documentReads: string[] = [];
    page.on("request", (request) => {
      if (request.url().includes("pstdio.notes.view.note-editor.file.load/execute")) documentReads.push(request.url());
    });
    await page.keyboard.type("First line title");
    await expect(editor).toHaveText("First line title");
    releaseResolution.resolve();
    await resolutionForwarded.promise;
    await expectOpenNote(page, "First line title");
    await expect(sidebar.getByRole("option", { name: "First line title", exact: true })).toBeVisible();
    await expect(editor).toBeFocused();
    expect(await mountedEditor!.evaluate((node) => node.isConnected)).toBe(true);
    expect(documentReads).toEqual([]);
    await page.keyboard.press("End");
    await page.keyboard.type(" and keep typing");
    await expect(editor).toHaveText("First line title and keep typing");
  } finally {
    releaseResolution.resolve();
    await page.unrouteAll({ behavior: "wait" });
    await request.delete(`${uiOrigin}/v1/projects/${project.id}`);
    rmSync(repoRoot, { recursive: true, force: true });
  }
});

test("keeps focus on a navigation control chosen while a note opens", async ({ page, request }) => {
  const repoRoot = mkdtempSync(join(tmpdir(), "pstdio-note-focus-"));
  const response = await request.post(`${uiOrigin}/v1/projects`, {
    data: folderProjectInput({ name: "Notes focus" }, repoRoot),
  });
  expect(response.ok()).toBe(true);
  const project = (await response.json()) as { id: string };
  const opening = Promise.withResolvers<void>();
  const releaseOpen = Promise.withResolvers<void>();
  try {
    await page.route(
      `**/projects/${project.id}/text-editing/open`,
      async (route) => {
        opening.resolve();
        await releaseOpen.promise;
        await route.continue();
      },
      { times: 1 },
    );
    await page.addInitScript(() => localStorage.setItem("onboarding-complete", "true"));
    await page.goto(`/projects/${project.id}/extensions/pstdio.notes/notes`);
    const sidebar = page.locator('[data-workbench-region="sidenav"]');
    await sidebar.getByRole("option", { name: "Notes", exact: true }).click();
    await sidebar.getByRole("button", { name: "New note", exact: true }).click();
    await opening.promise;
    const back = page.getByRole("button", { name: "Navigate back", exact: true });
    await back.focus();
    await expect(back).toBeFocused();

    releaseOpen.resolve();
    await expect(nativePublicTextEditor(page)).toHaveAttribute("contenteditable", "true");
    await page.evaluate(
      () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
    );
    await expect(back).toBeFocused();
  } finally {
    releaseOpen.resolve();
    await page.unrouteAll({ behavior: "wait" });
    await request.delete(`${uiOrigin}/v1/projects/${project.id}`);
    rmSync(repoRoot, { recursive: true, force: true });
  }
});

test("shows note files that an agent writes on disk without a reload", async ({ page, request }) => {
  const repoRoot = mkdtempSync(join(tmpdir(), "pstdio-note-disk-edit-"));
  const response = await request.post(`${uiOrigin}/v1/projects`, {
    data: folderProjectInput({ name: "Notes disk edits" }, repoRoot),
  });
  expect(response.ok()).toBe(true);
  const project = (await response.json()) as { id: string };
  try {
    const note = await executeNoteCommand(request, project.id, "create", { title: "Agent note" });
    const documents = join(repoRoot, ".pstdio/extension-storage/pstdio.notes/documents");
    const notePath = join(documents, note.id, "content.md");
    const header = readFileSync(notePath, "utf8");
    writeFileSync(notePath, `${header}\n\nOriginal text`);
    await page.addInitScript((projectId: string) => {
      if (window.top !== window) return;
      localStorage.setItem("onboarding-complete", "true");
      localStorage.setItem("dashboard-wb2:selected-project:global", projectId);
    }, project.id);
    const params = new URLSearchParams({
      resource: `pstdio://extension-resource/note/${note.id}?extensionId=pstdio.notes&projectId=${project.id}`,
    });
    await page.goto(`/projects/${project.id}/extensions/pstdio.notes/notes/note?${params}`);
    await verifyNativePublicTextEditor(page, "Original text");
    const sidebar = page.locator('[data-workbench-region="sidenav"]');
    await expect(sidebar.getByRole("option", { name: note.title, exact: true })).toBeVisible();

    // A stale editor could lead someone to overwrite an agent's work. One save must be enough.
    await expectOpenNote(page, note.title);
    const openedAt = await page.evaluate(() => performance.timeOrigin);
    writeFileSync(notePath, '---\ntitle: "Updated on disk"\n---\n\nText from the agent');
    await expect(nativePublicTextEditor(page)).toHaveText("Text from the agent", { timeout: 15_000 });
    await expectOpenNote(page, "Updated on disk");

    // A note folder written on disk appears in the tree.
    const added = join(documents, "agent-written");
    mkdirSync(added, { recursive: true });
    writeFileSync(join(added, "content.md"), '---\ntitle: "Written on disk"\n---\n\nNew body');
    await expect(sidebar.getByRole("option", { name: "Written on disk", exact: true })).toBeVisible({
      timeout: 15_000,
    });
    expect(await page.evaluate(() => performance.timeOrigin)).toBe(openedAt);
  } finally {
    await request.delete(`${uiOrigin}/v1/projects/${project.id}`);
    rmSync(repoRoot, { recursive: true, force: true });
  }
});
