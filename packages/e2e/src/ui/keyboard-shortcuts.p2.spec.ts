import { test as causalTest } from "../helpers/causal-evidence-test";
import { folderProjectInput } from "../helpers/folder-project";
import { expect, mergeTests, test as sessionTest } from "../scripts/session-test";
import { uiOrigin as apiBase } from "../ui-server";
import { test as notificationTest } from "./helpers/notification-settings";
import { installShortcutReferenceExtension } from "./helpers/shortcut-reference-extension";
import { showSidenavEntry } from "./helpers/sidenav-navigation";
import { changeThemeThroughCommandPalette } from "./helpers/theme-picker";

const test = mergeTests(notificationTest, sessionTest, causalTest);
test.use({ notificationsEnabled: true });

test("the fullscreen shortcut toggles from editing and completes shortcut mode", async ({ page, request }) => {
  const response = await request.post(`${apiBase}/v1/projects`, {
    data: folderProjectInput({ name: "Fullscreen shortcut" }),
  });
  expect(response.ok()).toBe(true);
  const project = (await response.json()) as { id: string };
  await page.addInitScript(() => localStorage.setItem("onboarding-complete", "true"));
  await page.goto(`/projects/${project.id}/extensions/pstdio.session-browser/conversations/compose`);
  const draft = page.locator('[data-workbench-region="main"]').getByRole("textbox").last();
  await draft.fill("Keep fullscreen draft");
  await page.keyboard.press("Alt+Shift+Z");
  await expect(page.getByRole("button", { name: "Exit Main fullscreen", exact: true })).toBeVisible();
  await expect(draft).toContainText("Keep fullscreen draft");
  await page.keyboard.press("Alt+Shift+Space");
  await expect(page.getByRole("region", { name: "Keyboard shortcut mode", exact: true })).toBeVisible();
  await page.keyboard.press("Alt+Shift+Z");
  await expect(page.getByRole("button", { name: "Enter Main fullscreen", exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Keyboard shortcut mode", exact: true })).toBeHidden();
  await expect(draft).toContainText("Keep fullscreen draft");
  await page.keyboard.press("ControlOrMeta+/");
  const reference = page.getByRole("dialog", { name: "Keyboard shortcuts", exact: true });
  await reference.getByRole("textbox", { name: "Search keyboard shortcuts" }).fill("fullscreen");
  const action = reference.getByRole("group", { name: "Toggle Main fullscreen", exact: true });
  await expect(action).toHaveCount(1);
  await expect(action.locator("kbd").last()).toHaveText("Z");
});

test("Create destinations use shortcut mode while history chords respect editing focus", async ({ page, request }) => {
  const response = await request.post(`${apiBase}/v1/projects`, {
    data: folderProjectInput({ name: "Direct core shortcuts" }),
  });
  expect(response.ok()).toBe(true);
  const project = (await response.json()) as { id: string };
  await page.goto(`/projects/${project.id}`);
  const home = new RegExp(`/projects/${project.id}/extensions/pstdio\\.home/home$`);
  await expect(page).toHaveURL(home);
  await expect(page.getByRole("button", { name: "Help", exact: true })).toBeVisible();
  await page.keyboard.press("Alt+Shift+Space");
  await page.keyboard.press("c");
  await page.keyboard.press("s");
  // Several harnesses offer New session; 1 picks the default.
  await page.keyboard.press("1");
  const draft = /\/extensions\/pstdio\.session-browser\/conversations\/new\?/;
  await expect(page).toHaveURL(draft);
  await expect(page.getByRole("region", { name: "Keyboard shortcut mode", exact: true })).toBeHidden();
  const composer = page.locator(
    '[data-workbench-panel="main"] [data-testid="content-editable"][contenteditable="true"]',
  );
  const help = page.getByRole("button", { name: "Help", exact: true });
  await expect(composer).toBeFocused();
  await page.keyboard.press("Alt+Shift+ArrowLeft");
  await expect(page).toHaveURL(draft);
  await help.focus();
  await page.keyboard.press("Alt+Shift+ArrowLeft");
  await expect(page).toHaveURL(home);
  await expect(page.getByRole("region", { name: "Keyboard shortcut mode", exact: true })).toBeHidden();
  await help.focus();
  await page.keyboard.press("Alt+Shift+ArrowRight");
  await expect(page).toHaveURL(draft);
  await expect(page.getByRole("region", { name: "Keyboard shortcut mode", exact: true })).toBeHidden();
  await expect(composer).toBeFocused();
  // Shortcut help is available outside inputs; history restores the composer's focus.
  await page.getByRole("button", { name: "Help", exact: true }).focus();
  await page.keyboard.press("ControlOrMeta+/");
  const reference = page.getByRole("dialog", { name: "Keyboard shortcuts", exact: true });
  await expect(reference).toBeVisible();
  await reference.getByRole("textbox", { name: "Search keyboard shortcuts" }).fill("Keyboard shortcuts");
  await expect(reference.getByRole("group", { name: "Keyboard shortcuts", exact: true })).toHaveCount(1);
  await expect(reference.getByRole("group", { name: "Keyboard shortcuts", exact: true }).locator("kbd")).toHaveCount(2);
});

test("direct panel shortcuts open, focus, move and close tabs without entering shortcut mode", async ({
  page,
  request,
}) => {
  const response = await request.post(`${apiBase}/v1/projects`, {
    data: folderProjectInput({ name: "Typed session tabs" }),
  });
  expect(response.ok()).toBe(true);
  const project = (await response.json()) as { id: string };
  await page.addInitScript(() => localStorage.setItem("onboarding-complete", "true"));
  await page.goto(`/projects/${project.id}/extensions/pstdio.session-browser/conversations`);
  await expect(page.getByRole("button", { name: "Help", exact: true })).toBeVisible();
  await expect(
    page.locator('[data-workbench-region="main"] [data-testid="content-editable"]').filter({ visible: true }),
  ).toBeVisible();
  const secondary = page.locator('[data-workbench-region="secondary"]');
  const before = await secondary.getByRole("tab").count();
  await page.keyboard.press("Alt+Shift+Enter");
  await page
    .getByRole("dialog", { name: "New tab · destination", exact: true })
    .getByRole("button", { name: /Secondary/ })
    .click();
  await page
    .getByRole("dialog", { name: "New tab · panel type", exact: true })
    .getByRole("button", { name: /New session/i })
    .click();
  await expect(secondary.getByRole("tab")).toHaveCount(before + 1);
  const composer = secondary.getByTestId("content-editable").filter({ visible: true });
  await expect(composer).toBeVisible();
  await page.keyboard.press("Alt+Shift+F");
  // Focus panel lists the editor before its resource menu, which can share the session title.
  await page
    .getByRole("dialog", { name: "Focus panel", exact: true })
    .getByRole("button", { name: /· Secondary \d+$/ })
    .first()
    .click();
  await expect(page.getByRole("region", { name: "Keyboard shortcut mode", exact: true })).toBeHidden();
  await expect(composer).toBeFocused();
  await page.keyboard.press("Alt+Shift+Space");
  await page.keyboard.press("Alt+Shift+M");
  await expect(page.getByRole("dialog", { name: "Move tab", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(secondary.getByRole("tab")).toHaveCount(before + 1);
  await page.keyboard.press("Alt+Shift+X");
  await page
    .getByRole("dialog", { name: "Close tab", exact: true })
    .getByRole("button", { name: /Secondary/ })
    .click();
  await expect(secondary.getByRole("tab")).toHaveCount(before);
  for (const [key, symbol, label] of [
    ["S", "Í", /Sidenav/],
    ["B", "ı", /Bottom Panel/],
    ["E", "Dead", /Side Panel/],
  ] as const) {
    const toggle = page
      .getByRole("group", { name: "Panel controls", exact: true, includeHidden: true })
      .getByRole("button", { name: label, includeHidden: true });
    const wasOpen = (await toggle.getAttribute("aria-pressed")) === "true";
    await page.keyboard.press(`Alt+Shift+${key}`);
    await expect(toggle).toHaveAttribute("aria-pressed", String(!wasOpen));
    await page.keyboard.press("Alt+Shift+Space");
    await page.keyboard.press(`Alt+Shift+${key}`);
    await expect(toggle).toHaveAttribute("aria-pressed", String(wasOpen));
    await expect(page.getByRole("region", { name: "Keyboard shortcut mode", exact: true })).toBeHidden();
    // macOS Option emits a symbol or dead key instead of the shortcut's letter.
    const input = {
      key: symbol,
      code: `Key${key}`,
      altKey: true,
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    };
    await page.locator("body").dispatchEvent("keydown", input);
    await expect(toggle).toHaveAttribute("aria-pressed", String(!wasOpen));
    await page.keyboard.press("Alt+Shift+Space");
    await page.locator("body").dispatchEvent("keydown", input);
    await expect(toggle).toHaveAttribute("aria-pressed", String(wasOpen));
    await expect(page.getByRole("region", { name: "Keyboard shortcut mode", exact: true })).toBeHidden();
    await page.keyboard.press("ControlOrMeta+/");
    const reference = page.getByRole("dialog", { name: "Keyboard shortcuts", exact: true });
    const search = reference.getByRole("textbox", { name: "Search keyboard shortcuts" });
    await search.fill("Keep this search");
    await search.dispatchEvent("keydown", input);
    await expect(toggle).toHaveAttribute("aria-pressed", String(!wasOpen));
    await page.keyboard.press(`Alt+Shift+${key}`);
    await expect(toggle).toHaveAttribute("aria-pressed", String(wasOpen));
    await expect(search).toBeFocused();
    await expect(search).toHaveValue("Keep this search");
    await page.keyboard.press("Escape");
  }
});

test("lists every registered keyboard shortcut", async ({ page, request }, testInfo) => {
  const response = await request.post(`${apiBase}/v1/projects`, {
    data: folderProjectInput({ name: "PS-299 Keyboard Shortcuts" }),
  });
  expect(response.ok()).toBe(true);
  const project = (await response.json()) as { id: string };
  const { instanceId } = await installShortcutReferenceExtension(request, apiBase, project.id);

  await page.addInitScript((selectedProjectId: string) => {
    localStorage.setItem("onboarding-complete", "true");
    localStorage.setItem("selected-agent", "pstdio.workbench-fixture.harness.fake");
    localStorage.setItem("dashboard-wb2:selected-project:global", selectedProjectId);
  }, project.id);
  await page.goto(`/projects/${project.id}/tickets`);
  await expect(page.getByRole("option", { name: "Tickets", exact: true }).first()).toBeVisible({ timeout: 30_000 });

  await page.getByRole("button", { name: "Help", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Keyboard shortcuts/ }).click();

  await expect(page.getByText("Keyboard shortcuts", { exact: true }).last()).toBeVisible();
  const dialog = page.getByRole("dialog").last();
  const search = dialog.getByRole("textbox", { name: "Search keyboard shortcuts" });
  // Built-in wording can change while the registered action and its chord stay the same.
  for (const commandId of [
    "workbench.toggleCommandPalette",
    "workbench.action.showCommands",
    "workbench.action.changeTheme",
    "workbench.action.navigateBack",
    "workbench.action.navigateForward",
    "workbench.toggleSideBar",
    "dashboard.openNotifications",
    "dashboard.openShortcuts",
  ]) {
    await search.fill(commandId);
    const action = dialog.getByRole("group");
    await expect(action).toHaveCount(1);
    await expect(action.locator("kbd").last()).toBeVisible();
  }
  await search.clear();
  for (const label of [
    "Shortcut greeting",
    "Go to shortcut destination",
    "Shortcut inspector",
    "Shortcut reference page + Shortcut inspector",
    "https://example.com/shortcuts",
  ]) {
    await expect(page.getByText(label, { exact: true }).last()).toBeVisible();
  }
  await testInfo.attach("shortcut-inventory", { body: await dialog.innerText(), contentType: "text/plain" });
  await dialog.getByRole("group", { name: "Go to shortcut destination", exact: true }).scrollIntoViewIfNeeded();
  await expect(dialog.getByRole("heading", { name: "Shortcut reference", exact: true })).toBeVisible();
  await expect(dialog.getByRole("group", { name: "Go to shortcut destination", exact: true })).toContainText(/J/i);
  for (const enabled of [false, true]) {
    const changed = await request.patch(`${apiBase}/v1/projects/${project.id}/extensions/${instanceId}`, {
      data: { enabled },
    });
    expect(changed.ok()).toBe(true);
    const greeting = dialog.getByRole("group", { name: "Shortcut greeting", exact: true });
    if (enabled) await expect(greeting).toHaveCount(1);
    else await expect(greeting).toHaveCount(0);
  }
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await page.keyboard.press("Alt+Shift+J");
  await expect(page).toHaveURL(/\/extensions\/e2e.shortcut-reference\/reference/);
  await page.keyboard.press("Alt+Shift+Q");
  await expect(page.getByText("Shortcut inspector", { exact: true }).first()).toBeVisible();
  const nextResponse = await request.post(`${apiBase}/v1/projects`, {
    data: folderProjectInput({ name: "Shortcut isolation" }),
  });
  expect(nextResponse.ok()).toBe(true);
  const nextProject = (await nextResponse.json()) as { id: string };
  await page.goto(`/projects/${nextProject.id}/tickets`);
  await page.getByRole("button", { name: "Help", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Keyboard shortcuts/ }).click();
  await expect(
    page.getByRole("dialog").last().getByRole("group", { name: "Shortcut greeting", exact: true }),
  ).toHaveCount(0);
});

test("the theme picker opens on the current theme and Escape keeps it", { tag: "@smoke" }, async ({
  page,
  request,
}) => {
  const response = await request.post(`${apiBase}/v1/projects`, {
    data: folderProjectInput({ name: "Theme Picker Project" }),
  });
  expect(response.ok()).toBe(true);
  const project = (await response.json()) as { id: string };
  const consoleErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });

  await page.addInitScript((selectedProjectId: string) => {
    localStorage.setItem("onboarding-complete", "true");
    localStorage.setItem("dashboard-wb2:selected-project:global", selectedProjectId);
    localStorage.setItem("theme-preference", "pstdio-dark");
  }, project.id);
  await page.goto(`/projects/${project.id}/tickets`);
  await expect(page.getByRole("option", { name: "Tickets", exact: true }).first()).toBeVisible({ timeout: 30_000 });
  const html = page.locator("html");
  const savedTheme = () => page.evaluate(() => localStorage.getItem("theme-preference"));

  // Keep a parked pointer from selecting a row when the keyboard opens the picker.
  await page.mouse.move(0, 0);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    await page.keyboard.press("Alt+Shift+T");
    const picker = page.getByRole("dialog", { name: "Command palette" });
    await expect(picker.getByRole("option", { selected: true })).toHaveText(/Prompt Dark/);
    await expect(html).toHaveAttribute("data-theme", "pstdio-dark");

    // Moving the highlight previews a theme without saving it.
    await page.keyboard.press("ArrowUp");
    await expect(html).not.toHaveAttribute("data-theme", "pstdio-dark");
    expect(await savedTheme()).toBe("pstdio-dark");

    await page.keyboard.press("Escape");
    await expect(html).toHaveAttribute("data-theme", "pstdio-dark");
    await page.keyboard.press("Escape");
    await expect(picker).toHaveCount(0);
    expect(await savedTheme()).toBe("pstdio-dark");
  }
  expect(consoleErrors.filter((error) => error.includes("Maximum update depth"))).toEqual([]);
});

test("changes and saves the theme through the command palette", { tag: "@smoke" }, async ({ page, request }) => {
  const response = await request.post(`${apiBase}/v1/projects`, {
    data: folderProjectInput({ name: "Command palette theme" }),
  });
  expect(response.ok()).toBe(true);
  const project = (await response.json()) as { id: string };
  await page.addInitScript((projectId: string) => {
    localStorage.setItem("onboarding-complete", "true");
    localStorage.setItem("dashboard-wb2:selected-project:global", projectId);
    if (!localStorage.getItem("theme-preference")) localStorage.setItem("theme-preference", "pstdio-dark");
  }, project.id);
  await page.goto(`/projects/${project.id}/tickets`);
  await expect(page.getByRole("option", { name: "Tickets", exact: true }).first()).toBeVisible();
  await changeThemeThroughCommandPalette(page);
});

test("main shortcuts navigate and open creation forms", { tag: "@smoke" }, async ({
  page,
  request,
  causalEvidence,
}) => {
  // Creating the project prepares its default tools cold, which took up to 58 s in release runs.
  // The journey then visits five destinations and opens three creation forms.
  test.setTimeout(180_000);
  causalEvidence.mark("project-create:started");
  const response = await request.post(`${apiBase}/v1/projects`, {
    data: folderProjectInput({ name: "Shortcut defaults" }),
  });
  expect(response.ok()).toBe(true);
  const project = (await response.json()) as { id: string };
  causalEvidence.mark("project-create:completed", { projectId: project.id });
  await installShortcutReferenceExtension(request, apiBase, project.id);
  await page.goto(`/projects/${project.id}/tickets`);
  await expect(page.getByRole("option", { name: /^Notes/ }).first()).toBeVisible({ timeout: 30_000 });
  const beforeSessions = page.url();
  await page.getByRole("option", { name: "Sessions", exact: true }).focus();
  await page.keyboard.press("Alt+Shift+Space");
  await page.keyboard.press("g");
  await page.keyboard.press("s");
  await expect(
    page.locator('[data-workbench-panel="side"]').getByRole("tab", { name: "Sessions", exact: true }),
  ).toBeVisible();
  await expect(page).toHaveURL(beforeSessions);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Close Sessions", exact: true }).click();
  for (const [key, label, destination] of [
    ["W", "Workspaces", /\/workspaces$/],
    ["N", "Notes", /\/notes$/],
    ["K", "Tickets", /\/tickets$/],
    ["A", "Pages", /\/artifacts$/],
  ] as const) {
    await page.getByRole("option", { name: "Home", exact: true }).click();
    await showSidenavEntry(page, label);
    const row = page.getByRole("option", { name: new RegExp(`^${label}`) }).first();
    await row.focus();
    await expect(page).not.toHaveURL(destination);
    await page.keyboard.press("Alt+Shift+Space");
    await page.keyboard.press("g");
    await page.keyboard.press(key);
    if (key === "K") {
      const choices = page.getByRole("dialog", { name: "Choose action", exact: true });
      await expect(choices.getByRole("button", { name: "Go to tickets 1", exact: true })).toBeVisible();
      await expect(choices.getByRole("button", { name: "Go to shortcut destination 2", exact: true })).toBeVisible();
      await page.keyboard.press("1");
    }
    await expect(page).toHaveURL(destination);
    await page.keyboard.press("Escape");
  }
  await page.keyboard.press("Alt+Shift+Space");
  await page.keyboard.press("g");
  await page.keyboard.press("h");
  await expect(page).toHaveURL(new RegExp(`/projects/${project.id}/extensions/pstdio\\.home/home$`));
  await page.keyboard.press("Alt+Shift+Space");
  await page.keyboard.press("c");
  await page.keyboard.press("n");
  // Created notes and tickets open as their own pages, named by the breadcrumb.
  const breadcrumb = page.getByRole("navigation", { name: "breadcrumb" });
  await expect(page).toHaveURL(/\/notes\/note\?resource=/);
  await expect(breadcrumb).toContainText("New note");
  await page.keyboard.press("Alt+Shift+Space");
  await page.keyboard.press("c");
  await page.keyboard.press("t");
  const ticketForm = page.getByRole("dialog").last();
  await expect(ticketForm.getByText("New ticket", { exact: true })).toBeVisible();
  // The dialog title appears before Planner finishes loading the form's properties.
  await expect(ticketForm.getByRole("button", { name: "Attach files", exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(ticketForm.getByText("Properties", { exact: true })).toBeVisible();
  await ticketForm.locator('[contenteditable="true"]').first().fill("# Shortcut ticket");
  await ticketForm.getByRole("button", { name: "Create ticket", exact: true }).click();
  causalEvidence.mark("ticket-create:clicked");
  await expect(ticketForm).not.toBeVisible();
  await expect(page).toHaveURL(/\/ticket\?resource=/);
  await expect(breadcrumb).toContainText("Shortcut ticket");
  await page.getByRole("button", { name: "Help", exact: true }).focus();
  causalEvidence.mark("workspace-shortcut:started");
  await page.keyboard.press("Alt+Shift+Space");
  await page.keyboard.press("c");
  await page.keyboard.press("w");
  causalEvidence.mark("workspace-shortcut:dispatched");
  const workspaceForm = page.frameLocator('iframe[title="Workspace action"]');
  await expect(page.getByRole("dialog", { name: "Create workspace", exact: true })).toBeVisible();
  causalEvidence.mark("workspace-dialog:visible");
  await workspaceForm.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.locator('iframe[title="Workspace action"]')).not.toBeVisible();
  await page.getByRole("button", { name: "Help", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Keyboard shortcuts/ }).click();
  const reference = page.getByRole("dialog").last();
  await reference.getByRole("textbox", { name: "Search keyboard shortcuts" }).fill("New note");
  await expect(reference.getByRole("heading", { name: /^Notes?$/ }).first()).toBeVisible();
  await expect(
    reference.getByRole("group", { name: "New note", exact: true }).first().locator("kbd").first(),
  ).toBeVisible();
});
