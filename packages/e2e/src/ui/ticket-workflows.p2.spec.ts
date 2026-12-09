import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { folderProjectInput } from "../helpers/folder-project";
import { createPlannerTicket, executePlannerCommand } from "../helpers/planner-api";
import { type APIRequestContext, test as base, expect, type Page } from "../scripts/session-test";
import { uiOrigin as apiBase } from "../ui-server";

const repoRoot = resolve(import.meta.dirname, "../../../..");
const fakeHarness = "pstdio.workbench-fixture.harness.fake";

const createFixture = async (request: APIRequestContext, page: Page) => {
  mkdirSync(resolve(repoRoot, "__test-tmp__"), { recursive: true });
  const repo = mkdtempSync(resolve(repoRoot, "__test-tmp__/ps326-workflow-"));
  execFileSync("git", ["init", "-b", "main", repo]);
  writeFileSync(resolve(repo, "README.md"), "Ticket workflow regression\n");
  execFileSync("git", ["-C", repo, "add", "README.md"]);
  execFileSync("git", [
    "-C",
    repo,
    "-c",
    "user.name=Test",
    "-c",
    "user.email=test@example.com",
    "commit",
    "-m",
    "init",
  ]);
  const created = await request.post(`${apiBase}/v1/projects`, {
    data: folderProjectInput({ name: "PS-326 ticket workflows" }, repo),
  });
  expect(created.ok()).toBe(true);
  const project = (await created.json()) as { id: string };
  const enabled = await request.post(
    `${apiBase}/v1/projects/${project.id}/extensions/installed/workbench-fixture/enable`,
    {
      data: {
        displayName: "Workbench fixture",
        extensionId: "pstdio.workbench-fixture",
        manifest: { id: "pstdio.workbench-fixture", name: "workbench-fixture" },
        name: "workbench-fixture",
        sourceHash: "ps326-workflows",
        sourceKind: "local_path",
        sourcePath: resolve(repoRoot, "packages/workbench-fixture"),
        sourceRef: null,
        version: null,
      },
    },
  );
  expect(enabled.ok()).toBe(true);
  const configured = await request.patch(`${apiBase}/v1/projects/${project.id}`, {
    data: { default_agent_id: fakeHarness, default_agent_model: null },
  });
  expect(configured.ok()).toBe(true);
  const ticket = await createPlannerTicket(request, apiBase, project.id, {
    content: "# Ticket workflow\n\nCheck navigation and actions.",
  });
  await page.addInitScript((projectId) => {
    localStorage.setItem("onboarding-complete", "true");
    localStorage.setItem("dashboard-wb2:selected-project:global", projectId);
    localStorage.setItem("selected-agent", "pstdio.workbench-fixture.harness.fake");
  }, project.id);
  return { project, repo, ticket };
};

const test = base.extend<{ fixture: Awaited<ReturnType<typeof createFixture>> }>({
  fixture: async ({ request, page }, use) => {
    const fixture = await createFixture(request, page);
    try {
      await use(fixture);
    } finally {
      try {
        const response = await request.delete(`${apiBase}/v1/projects/${fixture.project.id}`);
        expect(response.ok()).toBe(true);
      } finally {
        rmSync(fixture.repo, { recursive: true, force: true });
      }
    }
  },
});

const openTicket = async (page: Page, projectId: string) => {
  await page.goto(`/projects/${projectId}/extensions/pstdio.planner/tickets`);
  await page
    .getByTestId("renderer-card")
    .filter({ hasText: "Ticket workflow" })
    .getByText("Ticket workflow", { exact: true })
    .click();
  await expect(page.getByTestId("content-editable").filter({ visible: true }).first()).toContainText(
    "Check navigation and actions.",
  );
};

test("refreshes ticket files after creating a file", async ({ page, fixture }) => {
  await openTicket(page, fixture.project.id);
  await expect(page.getByRole("tab", { name: "Ticket", exact: true })).toHaveCount(0);
  await page
    .locator('[data-workbench-region="sidenav"]')
    .getByRole("option", {
      name: new RegExp(fixture.ticket.shorthand),
    })
    .click({ button: "right" });
  const fileResponse = page.waitForResponse(
    (response) =>
      response.url().includes("command.create-ticket-file/execute") && response.request().method() === "POST",
  );
  await page.getByRole("menuitem", { name: "New file", exact: true }).click();
  const file = (await (await fileResponse).json()).outcome.value as { name: string };
  await expect(page.getByRole("option", { name: file.name, exact: true })).toBeVisible();
  await page.getByRole("option", { name: file.name, exact: true }).click();
  await expect(page.getByTestId("content-editable").filter({ visible: true }).first()).toBeVisible();
});

for (const action of ["Delete workspace"]) {
  test(`${action} removes the linked workspace from the ticket`, async ({ page, request, fixture }) => {
    const { workspace } = await executePlannerCommand<{ workspace: { id: string; workspace_shorthand: string } }>(
      request,
      apiBase,
      fixture.project.id,
      "create-workspace",
      { ticket: fixture.ticket.id, provider_id: "pstdio.worktree", params: { base: "HEAD" } },
    );
    await openTicket(page, fixture.project.id);
    const workspaceRow = page
      .getByRole("option")
      .filter({ has: page.getByText(workspace.workspace_shorthand, { exact: true }) });
    // A ticket's linked workspace previews its Files landing in Side, so the ticket stays open in Main.
    // Its file tree reads exactly this workspace, and deleting from that tab removes it from the ticket.
    const workspaceTree = page.waitForRequest(
      (sent) => sent.url().includes("file-tree.tree.body/execute") && (sent.postData() ?? "").includes(workspace.id),
    );
    await workspaceRow.click();
    const workspaceTab = page
      .locator('[data-workbench-panel-header="side"]')
      .getByRole("tab", { name: "Files", exact: true });
    await expect(workspaceTab).toHaveAttribute("aria-selected", "true");
    await workspaceTree;
    await expect(page).toHaveURL(/\/ticket\?resource=/);
    await expect(page.getByRole("tab", { name: "Workspaces", exact: true })).toHaveCount(0);
    await workspaceTab.click({ button: "right" });
    await expect(page.getByRole("menuitem", { name: "Delete workspace", exact: true })).toBeVisible();
    const response = page.waitForResponse(
      (response) => response.url().includes(".command.show-delete/execute") && response.request().method() === "POST",
    );
    await page.getByRole("menuitem", { name: action, exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Delete workspace", exact: true }).click();
    expect((await response).ok()).toBe(true);
    await openTicket(page, fixture.project.id);
    await expect(workspaceRow).toHaveCount(0);
  });
}

test("opens ticket action sessions and hides the lone Sessions page tab", async ({ page, fixture }) => {
  await openTicket(page, fixture.project.id);
  const ticketUrl = page.url();
  let sessionId = "";
  for (const action of ["Refine ticket", "Break into sub-tickets"]) {
    await page
      .getByRole("button", { name: `Actions for ${fixture.ticket.shorthand} Ticket workflow`, exact: true })
      .click();
    await page.getByRole("menuitem", { name: action, exact: true }).click();
    const dialog = page.getByRole("dialog").filter({ has: page.getByText(action, { exact: true }) });
    await expect(dialog).toBeVisible();
    const response = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        /command\.(refine-ticket|break-into-sub-tickets)\/execute/.test(response.url()),
    );
    await dialog.getByRole("button", { name: "Run", exact: true }).click();
    const outcome = (await (await response).json()).outcome;
    expect(outcome.ok).toBe(true);
    sessionId = outcome.value.id;
    const sidePanel = page.getByTestId("workbench-side-panel-attached");
    await expect(sidePanel).toBeVisible();
    await expect(sidePanel.getByRole("tab")).toHaveCount(1);
    await expect(sidePanel.getByRole("tab", { name: outcome.value.title, exact: true })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(sidePanel.locator('[data-testid="content-editable"][contenteditable="true"]:visible')).toBeVisible();
    await expect(page).toHaveURL(ticketUrl);
  }
  await page.getByRole("button", { name: /PS-326 ticket workflows$/ }).click();
  await page.getByRole("option", { name: "Sessions", exact: true }).first().click();
  await page.getByRole("option", { name: /Break into sub-tickets:/ }).click();
  await expect(page).toHaveURL(
    new RegExp(`/extensions/pstdio\\.session-browser/conversation\\?resource=.*${sessionId}`),
  );
  await expect(page.getByRole("tab", { name: "Session", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Close Session", exact: true })).toHaveCount(0);
});

test("Implement ticket starts from the chosen base branch", async ({ page, fixture }) => {
  const git = (...args: string[]) => execFileSync("git", ["-C", fixture.repo, ...args], { encoding: "utf8" }).trim();
  git("checkout", "-q", "-b", "feature/base");
  writeFileSync(resolve(fixture.repo, "base.txt"), "Base branch\n");
  git("add", "base.txt");
  git("-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-q", "-m", "base");
  const baseSha = git("rev-parse", "HEAD");
  git("checkout", "-q", "main");

  await openTicket(page, fixture.project.id);
  await page
    .getByRole("button", { name: `Actions for ${fixture.ticket.shorthand} Ticket workflow`, exact: true })
    .click();
  await page.getByRole("menuitem", { name: "Implement ticket", exact: true }).click();
  const dialog = page.getByRole("dialog").filter({ has: page.getByText("Implement ticket", { exact: true }) });
  await expect(dialog.getByRole("button", { name: "Git worktree", exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "main", exact: true }).click();
  await page.getByRole("menuitem", { name: "feature/base", exact: true }).click();
  const response = page.waitForResponse(
    (response) => response.request().method() === "POST" && response.url().includes("command.run-attempt/execute"),
  );
  await dialog.getByRole("button", { name: "Run", exact: true }).click();
  const outcome = (await (await response).json()).outcome;
  expect(outcome.ok).toBe(true);
  expect(outcome.value.decision).toBe("started");
  expect(
    execFileSync("git", ["-C", outcome.value.workspace.root_path, "rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
  ).toBe(baseSha);
});

test("Implement ticket shows why the ticket cannot start after its dialog closes", async ({
  page,
  request,
  fixture,
}) => {
  const blocker = await createPlannerTicket(request, apiBase, fixture.project.id, {
    content: "# Blocker\n\nFinish this first.",
  });
  await executePlannerCommand(request, apiBase, fixture.project.id, "update-ticket", {
    id: fixture.ticket.id,
    dependsOn: [blocker.shorthand],
  });

  await openTicket(page, fixture.project.id);
  await page
    .getByRole("button", { name: `Actions for ${fixture.ticket.shorthand} Ticket workflow`, exact: true })
    .click();
  await page.getByRole("menuitem", { name: "Implement ticket", exact: true }).click();
  const dialog = page.getByRole("dialog").filter({ has: page.getByText("Implement ticket", { exact: true }) });
  await dialog.getByRole("button", { name: "Run", exact: true }).click();

  await expect(dialog).toBeHidden();
  await page.locator('[data-status-bar-item="workbench.system-activity"]').click();
  await expect(page.getByRole("alert").filter({ hasText: "Implement ticket" })).toContainText(blocker.shorthand);
  await page.getByRole("button", { name: "Review change", exact: true }).click();
  const recoveryDetails = page.getByRole("dialog", { name: "Recover changes" });
  await expect(recoveryDetails.getByRole("button", { name: "Copy action details", exact: true })).toBeEnabled();
  await expect(recoveryDetails.getByRole("button", { name: "Inspect resources", exact: true })).toHaveCount(0);
});
