import { rmSync } from "node:fs";
import type { WebSocketRoute } from "@playwright/test";
import { folderProjectInput } from "../helpers/folder-project";
import { homePage } from "../helpers/home-loading";
import { expect, test } from "../scripts/session-test";
import { uiOrigin as apiBase } from "../ui-server";
import { createGitRepo } from "./helpers/workspace-session-attempt";

const prepareDashboard = async (page: import("@playwright/test").Page, projectId: string) => {
  await page.addInitScript((selectedProjectId) => {
    localStorage.setItem("onboarding-complete", "true");
    localStorage.setItem("selected-agent", "pstdio.workbench-fixture.harness.fake");
    localStorage.setItem("dashboard-wb2:selected-project:global", selectedProjectId);
  }, projectId);
};

const openWorkspaceTerminal = async (page: import("@playwright/test").Page, workspaceName: string) => {
  const workspaceRow = page
    .getByRole("region", { name: "Main", exact: true })
    .getByRole("option")
    .filter({ hasText: workspaceName })
    .first();
  await expect(workspaceRow).toBeVisible({ timeout: 30_000 });
  await workspaceRow.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Open terminal", exact: true }).click();
  await expect(page.getByRole("region", { name: "Secondary Panel" })).toBeVisible();
};

const openWorkspace = async (page: import("@playwright/test").Page, workspaceName: string) => {
  const workspaceRow = page
    .getByRole("region", { name: "Main", exact: true })
    .getByRole("option")
    .filter({ hasText: workspaceName })
    .first();
  await expect(workspaceRow).toBeVisible({ timeout: 30_000 });
  await workspaceRow.click();
  await expect(page).toHaveURL(/\/workspace\?resource=/);
  const breadcrumb = page
    .locator('[data-workbench-panel-header="main"]')
    .getByRole("navigation", { name: "breadcrumb" });
  await expect(breadcrumb).toContainText(workspaceName);
  await expect(
    page.locator('[data-workbench-tab-tray="main"]').getByRole("tab", { name: "Files", exact: true }),
  ).toBeVisible();
};

const showSecondaryPanel = async (page: import("@playwright/test").Page) => {
  const showSecondary = page.getByRole("button", { name: "Show Bottom Panel" });
  if (await showSecondary.isVisible()) await showSecondary.click();
  await expect(page.getByRole("region", { name: "Secondary Panel" })).toBeVisible();
};

const expectTerminalPwd = async (page: import("@playwright/test").Page, expectedPath: string) => {
  const terminalInput = page.getByRole("textbox", { name: "Terminal input" });
  await expect(terminalInput).toBeFocused();
  await terminalInput.pressSequentially("pwd");
  await terminalInput.press("Enter");
  await expect(page.locator(".xterm:visible .xterm-rows")).toContainText(expectedPath);
};

const persistHiddenLauncherAsActive = async (page: import("@playwright/test").Page) => {
  await page.waitForTimeout(300);
  const updatedKeys = await page.evaluate(() => {
    const keys = Object.keys(localStorage).filter((candidate) => {
      if (!candidate.startsWith("dashboard-wb2:layout:")) return false;
      return localStorage.getItem(candidate)?.includes('"viewId":"pstdio.pstdio-terminal.view.terminal"') === true;
    });

    for (const key of keys) {
      const persisted = JSON.parse(localStorage.getItem(key) ?? "") as {
        layout: {
          activeWidgetId?: string;
          regions: { secondary: { activeWidgetId?: string } };
        };
      };
      persisted.layout.activeWidgetId = "workbench.terminal.launcher";
      persisted.layout.regions.secondary.activeWidgetId = "workbench.terminal.launcher";
      localStorage.setItem(key, JSON.stringify(persisted));
    }
    return keys;
  });

  expect(updatedKeys.length).toBeGreaterThan(0);
};

test("opens default and worktree terminals in their effective workspace directories", async ({ page, request }) => {
  const repoRoot = createGitRepo("pstdio-ps-43-", "workspace terminal e2e");
  const projectResponse = await request.post(`${apiBase}/v1/projects`, {
    data: folderProjectInput({ name: "PS-43 Workspace Terminal" }, repoRoot),
  });
  expect(projectResponse.ok()).toBe(true);
  const project = (await projectResponse.json()) as { id: string };

  try {
    const workspaceResponse = await request.post(`${apiBase}/v1/workspaces`, {
      data: { project_id: project.id, provider_id: "pstdio.worktree", params: {} },
    });
    expect(workspaceResponse.ok()).toBe(true);
    const worktree = (await workspaceResponse.json()) as {
      workspace_shorthand: string;
      root_path: string;
    };

    await prepareDashboard(page, project.id);
    await page.goto(`/projects/${project.id}/extensions/pstdio.pstdio-workspaces/workspaces`);

    await openWorkspaceTerminal(page, "Project folder");
    await expectTerminalPwd(page, repoRoot);

    await openWorkspaceTerminal(page, worktree.workspace_shorthand);
    await expectTerminalPwd(page, worktree.root_path);
  } finally {
    await request.delete(`${apiBase}/v1/projects/${project.id}`);
    rmSync(repoRoot, { recursive: true, force: true });
  }
});

test("shows a pending terminal until the socket reports the result without replaying the open", async ({
  page,
  request,
}) => {
  const created = await request.post(`${apiBase}/v1/projects`, {
    data: folderProjectInput({ name: "Terminal startup feedback" }),
  });
  expect(created.ok()).toBe(true);
  const project = (await created.json()) as { id: string };
  const opening = Promise.withResolvers<WebSocketRoute>();
  let openRequests = 0;

  try {
    await page.routeWebSocket(/\/v1\/terminal(?:\?|$)/, (socket) => {
      socket.onMessage((message) => {
        const { type } = JSON.parse(String(message)) as { type: string };
        if (type === "open" || type === "openView") {
          openRequests += 1;
          opening.resolve(socket);
        }
      });
    });
    await prepareDashboard(page, project.id);
    await page.goto(`/projects/${project.id}/extensions/pstdio.pstdio-workspaces/workspaces`);
    await openWorkspaceTerminal(page, "Project folder");
    const terminal = page.getByRole("region", { name: "Secondary Panel" });
    await expect(terminal.getByRole("status").filter({ hasText: /opening terminal/i })).toBeVisible();

    const socket = await opening.promise;
    await socket.close({ code: 1011, reason: "Connection lost during startup" });

    await expect(terminal.getByRole("alert")).toBeVisible();
    await expect(terminal.getByRole("status").filter({ hasText: /opening terminal/i })).toHaveCount(0);
    expect(openRequests).toBe(1);
  } finally {
    await request.delete(`${apiBase}/v1/projects/${project.id}`);
  }
});

test("restores the first terminal when the hidden launcher was persisted active", async ({ page, request }) => {
  const projectResponse = await request.post(`${apiBase}/v1/projects`, {
    data: folderProjectInput({ name: "PS-43 Restored Terminal" }),
  });
  expect(projectResponse.ok()).toBe(true);
  const project = (await projectResponse.json()) as { id: string };

  try {
    await prepareDashboard(page, project.id);
    await page.goto(`/projects/${project.id}`);
    await expect(homePage(page)).toBeVisible();

    const showSecondary = page.getByRole("button", { name: "Show Bottom Panel" });
    if (await showSecondary.isVisible()) await showSecondary.click();
    await page.locator('[data-workbench-panel-header="secondary"]').getByRole("button", { name: "Add panel" }).click();
    await page.getByRole("menuitem", { name: "Open terminal", exact: true }).click();
    await expect(page.getByRole("textbox", { name: "Terminal input" })).toBeVisible();

    await page.getByRole("button", { name: "Hide Bottom Panel" }).click();
    await persistHiddenLauncherAsActive(page);
    await page.reload();
    await expect(homePage(page)).toBeVisible();
    await page.getByRole("button", { name: "Show Bottom Panel" }).click();

    await expect(page.locator(".xterm:visible")).toHaveCount(1);
    const terminalInput = page.getByRole("textbox", { name: "Terminal input" });
    await terminalInput.pressSequentially("echo __ps43_restored_terminal__");
    await terminalInput.press("Enter");
    await expect(page.locator(".xterm:visible .xterm-rows")).toContainText("__ps43_restored_terminal__");
  } finally {
    await request.delete(`${apiBase}/v1/projects/${project.id}`);
  }
});

test("keeps a workspace terminal in its worktree and alive when the workspace is reopened", async ({
  page,
  request,
}) => {
  const repoRoot = createGitRepo("pstdio-ps-296-terminal-", "workspace terminal return e2e");
  const projectResponse = await request.post(`${apiBase}/v1/projects`, {
    data: folderProjectInput({ name: "PS-296 Workspace Terminal Return" }, repoRoot),
  });
  expect(projectResponse.ok()).toBe(true);
  const project = (await projectResponse.json()) as { id: string };

  try {
    const workspaceResponse = await request.post(`${apiBase}/v1/workspaces`, {
      data: { project_id: project.id, provider_id: "pstdio.worktree", params: {} },
    });
    expect(workspaceResponse.ok()).toBe(true);
    const workspace = (await workspaceResponse.json()) as {
      workspace_shorthand: string;
      root_path: string;
    };

    await prepareDashboard(page, project.id);
    await page.goto(`/projects/${project.id}/extensions/pstdio.pstdio-workspaces/workspaces`);
    await openWorkspace(page, workspace.workspace_shorthand);
    await showSecondaryPanel(page);
    await page.locator('[data-workbench-panel-header="secondary"]').getByRole("button", { name: "Add panel" }).click();
    await page.getByRole("menuitem", { name: "Open terminal", exact: true }).click();
    await page.locator(".xterm:visible").click();
    await expectTerminalPwd(page, workspace.root_path);

    const terminalInput = page.getByRole("textbox", { name: "Terminal input" });
    await terminalInput.pressSequentially(
      "export PSTDIO_TERMINAL_RETURN_STATE=kept; printf '__ps296_set__%s__\\n' \"$PSTDIO_TERMINAL_RETURN_STATE\"",
    );
    await terminalInput.press("Enter");
    await expect(page.locator(".xterm:visible .xterm-rows")).toContainText("__ps296_set__kept__");

    await page.getByRole("button", { name: "Navigate back" }).click();
    await expect(
      page
        .getByRole("region", { name: "Main", exact: true })
        .getByRole("option")
        .filter({ hasText: workspace.workspace_shorthand })
        .first(),
    ).toBeVisible();
    await openWorkspace(page, workspace.workspace_shorthand);
    await showSecondaryPanel(page);
    await page.locator(".xterm:visible").click();
    await terminalInput.pressSequentially("printf '__ps296_state__%s__\\n' \"$PSTDIO_TERMINAL_RETURN_STATE\"");
    await terminalInput.press("Enter");

    await expect(page.locator(".xterm:visible .xterm-rows")).toContainText("__ps296_state__kept__");
    await page.reload();
    await showSecondaryPanel(page);
    await page.locator(".xterm:visible").click();
    await terminalInput.pressSequentially("printf '__ps296_reload__%s__\\n' \"$PSTDIO_TERMINAL_RETURN_STATE\"");
    await terminalInput.press("Enter");
    await expect(page.locator(".xterm:visible .xterm-rows")).toContainText("__ps296_reload__kept__");
  } finally {
    await request.delete(`${apiBase}/v1/projects/${project.id}`);
    rmSync(repoRoot, { recursive: true, force: true });
  }
});

const readShellPid = async (page: import("@playwright/test").Page) => {
  const terminalInput = page.getByRole("textbox", { name: "Terminal input" });
  await expect(terminalInput).toBeFocused();
  await terminalInput.pressSequentially("printf 'PSTDIO_SHELL:%s:\\n' $$");
  await terminalInput.press("Enter");
  const rows = page.locator(".xterm:visible .xterm-rows");
  await expect(rows).toContainText(/PSTDIO_SHELL:\d+:/);
  const shown = await rows.innerText();
  const pid = Number(/PSTDIO_SHELL:(\d+):/.exec(shown)?.[1] ?? 0);
  expect(pid).toBeGreaterThan(0);
  return pid;
};

const isAlive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

test("closing a terminal tab leaves no shell process behind", async ({ page, request }) => {
  const projectResponse = await request.post(`${apiBase}/v1/projects`, {
    data: folderProjectInput({ name: "Terminal Cleanup" }),
  });
  expect(projectResponse.ok()).toBe(true);
  const project = (await projectResponse.json()) as { id: string };

  try {
    await prepareDashboard(page, project.id);
    await page.goto(`/projects/${project.id}`);
    // The project layout replaces the initial layout after its data loads.
    await expect(homePage(page)).toBeVisible();

    const showSecondary = page.getByRole("button", { name: "Show Bottom Panel" });
    if (await showSecondary.isVisible()) await showSecondary.click();
    await page.locator('[data-workbench-panel-header="secondary"]').getByRole("button", { name: "Add panel" }).click();
    await page.getByRole("menuitem", { name: "Open terminal", exact: true }).click();
    await expect(page.getByRole("textbox", { name: "Terminal input" })).toBeVisible();

    const shellPid = await readShellPid(page);
    expect(isAlive(shellPid)).toBe(true);

    await page
      .locator('[data-workbench-panel-header="secondary"]')
      .getByRole("button", { name: /^Close / })
      .first()
      .click();
    await expect(page.locator(".xterm:visible")).toHaveCount(0);

    await expect(() => expect(isAlive(shellPid)).toBe(false)).toPass({ timeout: 10_000 });
  } finally {
    await request.delete(`${apiBase}/v1/projects/${project.id}`);
  }
});

// Critical: completing a delayed terminal load must respect a newer keyboard focus choice.
test("keeps tab-menu focus when the terminal renderer finishes loading", async ({ page, request }) => {
  const response = await request.post(`${apiBase}/v1/projects`, {
    data: folderProjectInput({ name: "Terminal focus ownership" }),
  });
  expect(response.ok()).toBe(true);
  const project = (await response.json()) as { id: string };
  const requested = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  await page.route(/\/assets\/[^/]*terminal[^/]*\.js$/, async (route) => {
    requested.resolve();
    await release.promise;
    await route.continue();
  });
  try {
    await prepareDashboard(page, project.id);
    await page.goto(`/projects/${project.id}`);
    await expect(homePage(page)).toBeVisible();
    const showBottom = page.getByRole("button", { name: "Show Bottom Panel", exact: true });
    if (await showBottom.isVisible()) await showBottom.click();
    const header = page.locator('[data-workbench-panel-header="secondary"]');
    await header.getByRole("button", { name: "Add panel", exact: true }).click();
    await page.getByRole("menuitem", { name: "Open terminal", exact: true }).click();
    await requested.promise;
    // The previous click can leave the pointer inside the keyboard-opened menu as it animates.
    await page.mouse.move(0, 0);
    const tab = header.getByRole("tab").first();
    await tab.focus();
    await page.keyboard.press("Shift+F10");
    const reset = page.getByRole("menuitem", { name: "Reset layout", exact: true });
    await expect(reset).toBeVisible();
    const menu = page.getByRole("menu");
    await expect(menu).toBeFocused();
    await page.keyboard.press("End");
    await expect(reset).toHaveAttribute("data-highlighted", "");
    await expect(menu).toBeFocused();
    release.resolve();
    await expect(page.getByRole("textbox", { name: "Terminal input" })).toBeVisible();
    await expect(menu).toBeFocused();
    await reset.click();
    await expect(tab).toHaveCount(0);
  } finally {
    release.resolve();
    await request.delete(`${apiBase}/v1/projects/${project.id}`);
  }
});

test("disabling the installed Terminal removes its action and re-enabling opens one fresh terminal", async ({
  page,
  request,
}) => {
  const created = await request.post(`${apiBase}/v1/projects`, {
    data: folderProjectInput({ name: "Terminal lifecycle" }),
  });
  expect(created.ok()).toBe(true);
  const project = await created.json();
  try {
    await prepareDashboard(page, project.id);
    await page.goto(`/projects/${project.id}/extensions/pstdio.pstdio-workspaces/workspaces`);
    await openWorkspaceTerminal(page, "Project folder");
    const listing = await (await request.get(`${apiBase}/v1/projects/${project.id}/extensions`)).json();
    const owner = listing.extensions.find(
      (extension: { extensionId: string }) => extension.extensionId === "pstdio.pstdio-terminal",
    );
    expect(owner.enabled).toBe(true);
    const disabledRegistration = page.waitForEvent(
      "console",
      (message) => message.text().includes('"event":"registration-ready"') && message.text().includes(project.id),
    );
    expect(
      (
        await request.patch(`${apiBase}/v1/projects/${project.id}/extensions/${owner.id}`, { data: { enabled: false } })
      ).ok(),
    ).toBe(true);
    await disabledRegistration;
    await expect(page.getByRole("textbox", { name: "Terminal input" })).toHaveCount(0);
    const row = page
      .getByRole("region", { name: "Main", exact: true })
      .getByRole("option")
      .filter({ hasText: "Project folder" })
      .first();
    await row.click({ button: "right" });
    await expect(page.getByRole("menuitem", { name: "Open terminal", exact: true })).toHaveCount(0);
    await page.keyboard.press("Escape");
    const enabledRegistration = page.waitForEvent(
      "console",
      (message) => message.text().includes('"event":"registration-ready"') && message.text().includes(project.id),
    );
    expect(
      (
        await request.patch(`${apiBase}/v1/projects/${project.id}/extensions/${owner.id}`, { data: { enabled: true } })
      ).ok(),
    ).toBe(true);
    await enabledRegistration;
    await openWorkspaceTerminal(page, "Project folder");
    await expect(page.locator(".xterm:visible")).toHaveCount(1);
    const input = page.getByRole("textbox", { name: "Terminal input" });
    const rows = page.locator(".xterm:visible .xterm-rows");
    await expect(rows).toContainText(/\S/);
    await expect(input).toBeFocused();
    await input.pressSequentially("echo TERMINAL_REENABLED");
    await input.press("Enter");
    await expect(rows).toContainText("TERMINAL_REENABLED");
  } finally {
    await request.delete(`${apiBase}/v1/projects/${project.id}`);
  }
});

const openHomeTerminal = async (page: import("@playwright/test").Page, marker: string) => {
  await showSecondaryPanel(page);
  await page.locator('[data-workbench-panel-header="secondary"]').getByRole("button", { name: "Add panel" }).click();
  await page.getByRole("menuitem", { name: "Open terminal", exact: true }).click();
  const terminalInput = page.getByRole("textbox", { name: "Terminal input" });
  await expect(terminalInput).toBeFocused();
  await terminalInput.pressSequentially(`echo ${marker}`);
  await terminalInput.press("Enter");
  await expect(page.locator(".xterm:visible .xterm-rows")).toContainText(marker);
};

const expectTerminalAnswers = async (page: import("@playwright/test").Page, previous: string, marker: string) => {
  const rows = page.locator(".xterm:visible .xterm-rows");
  await expect(rows).toContainText(previous);
  await page.locator(".xterm:visible").click();
  await page.keyboard.type(`echo ${marker}`);
  await page.keyboard.press("Enter");
  await expect(rows).toContainText(marker);
};

// A hidden React Activity disposes the xterm but keeps component state; the returning xterm must rebind its session.
test("keeps a terminal connected after another desktop project tab was shown", async ({ page, request }) => {
  const projects = await Promise.all(
    ["Desktop terminal return", "Desktop other project"].map(async (name) => {
      const created = await request.post(`${apiBase}/v1/projects`, { data: folderProjectInput({ name }) });
      expect(created.ok()).toBe(true);
      return (await created.json()) as { id: string; name: string };
    }),
  );
  const [first, second] = projects;
  const projectTab = (name: string) => page.getByRole("tab", { name, exact: true });

  try {
    await prepareDashboard(page, first.id);
    await page.addInitScript(
      (projectIds) => {
        if (window.top !== window) return;
        Object.assign(window, {
          promptStudioDesktop: {
            getAppInfo: async () => ({ platform: "darwin" }),
            getProjectTabs: async () => ({ projectIds }),
            setProjectTabs: async () => undefined,
            getWorkbenchState: async () => ({ values: {} }),
            setWorkbenchItem: async () => undefined,
          },
        });
      },
      [first.id, second.id],
    );
    await page.goto(`/projects/${first.id}`);
    await expect(projectTab(first.name)).toHaveAttribute("aria-selected", "true");
    await expect(homePage(page)).toBeVisible();
    await openHomeTerminal(page, "__desktop_terminal__");

    await projectTab(second.name).click();
    await expect(projectTab(second.name)).toHaveAttribute("aria-selected", "true");
    await projectTab(first.name).click();
    await expect(projectTab(first.name)).toHaveAttribute("aria-selected", "true");
    await expectTerminalAnswers(page, "__desktop_terminal__", "__desktop_terminal_back__");
  } finally {
    await Promise.all(projects.map((project) => request.delete(`${apiBase}/v1/projects/${project.id}`)));
  }
});
