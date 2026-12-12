import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createPlannerTicket } from "../helpers/planner-api";
import { type APIRequestContext, expect, type Page, test } from "../scripts/session-test";
import { uiOrigin as apiBase } from "../ui-server";
import { createResourceActionsProject, prepareResourceActionsDashboard } from "./helpers/resource-actions";

const fixtures: { projectId: string; folder: string }[] = [];
const createProject = async (request: APIRequestContext) => {
  const tempRoot = resolve(import.meta.dirname, "../../../../__test-tmp__");
  mkdirSync(tempRoot, { recursive: true });
  const folder = mkdtempSync(resolve(tempRoot, "command-failures-"));
  execFileSync("git", ["init", "-b", "main", folder]);
  writeFileSync(resolve(folder, "README.md"), "Command failure validation\n");
  execFileSync("git", ["-C", folder, "add", "."]);
  execFileSync("git", [
    "-C",
    folder,
    "-c",
    "user.name=Test",
    "-c",
    "user.email=test@example.com",
    "commit",
    "-qm",
    "initial",
  ]);
  const project = await createResourceActionsProject(request, folder);
  fixtures.push({ projectId: project.id, folder });
  return project;
};
test.afterEach(async ({ page, request }) => {
  // Project deletion can refresh metadata; finish interceptions before removing their data.
  await page.unrouteAll({ behavior: "wait" });
  for (const fixture of fixtures.splice(0)) {
    await request.delete(`${apiBase}/v1/projects/${fixture.projectId}`);
    rmSync(fixture.folder, { recursive: true, force: true });
  }
});

const failure = "The command could not connect.";
const archiveCommand = "pstdio.planner.command.archive-ticket";

const failCommand = async (page: Page, commandId: string, transport = false) => {
  await page.route(`**/extensions/commands/${commandId}/execute`, (route) =>
    route.fulfill({
      status: transport ? 503 : 200,
      contentType: "application/json",
      body: JSON.stringify(
        transport
          ? { message: failure }
          : {
              commandId,
              extensionId: "pstdio.planner",
              outcome: { ok: false, status: "error", reason: failure, error: { message: failure }, notices: [] },
            },
      ),
    }),
  );
};

const openBoard = async (page: Page, projectId: string) => {
  await prepareResourceActionsDashboard(page, projectId);
  await page.goto(`/projects/${projectId}/extensions/pstdio.planner/tickets`);
  await page
    .locator('[data-workbench-region="sidenav"]')
    .getByRole("option", { name: "Tickets", exact: true })
    .first()
    .click();
};

test("a stalled ticket board is reported in System activity and clears after recovery", async ({ page, request }) => {
  const project = await createProject(request);
  const ticket = await createPlannerTicket(request, apiBase, project.id, { content: "# Delayed board" });
  const release = Promise.withResolvers<void>();
  const boardQuery = "**/extensions/commands/*.view.tickets.kanban.query/execute";
  await page.route(boardQuery, async (route) => {
    await release.promise;
    await route.continue();
  });
  try {
    await prepareResourceActionsDashboard(page, project.id);
    await Promise.all([
      page.waitForRequest(boardQuery, { timeout: 30_000 }),
      page.goto(`/projects/${project.id}/extensions/pstdio.planner/tickets`),
    ]);
    const activity = page.locator('[data-status-bar-item="workbench.system-activity"]');
    await activity.click();
    const notices = page.getByRole("region", { name: /System (notice|error) list/ });
    await expect(notices.getByText("Waiting for Tickets", { exact: true })).toBeVisible();
    release.resolve();
    await expect(page.getByTestId("renderer-card").filter({ hasText: ticket.title }).first()).toBeVisible();
    await expect(page.getByText("Waiting for Tickets", { exact: true })).toHaveCount(0);
  } finally {
    release.resolve();
  }
});

for (const transport of [false, true]) {
  test(`a failing kanban row action produces one report (${transport ? "transport" : "outcome"})`, async ({
    page,
    request,
  }) => {
    const project = await createProject(request);
    const ticket = await createPlannerTicket(request, apiBase, project.id, { content: "# Failed row action" });
    await failCommand(page, archiveCommand, transport);
    await openBoard(page, project.id);
    const card = page.getByTestId("renderer-card").filter({ hasText: ticket.title }).first();
    await card.click({ button: "right" });
    await page.getByRole("menuitem", { name: "Archive", exact: true }).click();
    await expect(page.getByText("Archive failed", { exact: true })).toHaveCount(1);
    await expect(page.getByText("Extension command failed", { exact: true })).toHaveCount(0);
    await expect(card).toBeVisible();
    await test.info().attach("failure-report", {
      path: await page
        .screenshot({ path: test.info().outputPath("failure-report.png") })
        .then(() => test.info().outputPath("failure-report.png")),
      contentType: "image/png",
    });
  });
}

test("a failing keybinding produces one report", async ({ page, request }) => {
  const project = await createProject(request);
  const ticket = await createPlannerTicket(request, apiBase, project.id, { content: "# Failed keybinding" });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/extensions/ui", async (route) => {
    const response = await route.fetch();
    const metadata = await response.json();
    metadata.keybindings = [
      ...(metadata.keybindings ?? []),
      {
        id: "failure-report",
        extensionId: "pstdio.planner",
        key: "Ctrl+Shift+Y",
        canonicalChord: "Ctrl+Shift+Y",
        parsed: { key: "Y", ctrl: true, shift: true, alt: false, meta: false, modifiers: ["Control", "Shift"] },
        action: {
          kind: "command",
          target: {
            command: { kind: "command", extensionId: "pstdio.planner", id: "archive-ticket" },
            params: { ticketId: ticket.id },
          },
        },
      },
    ];
    await route.fulfill({ response, json: metadata });
  });
  await failCommand(page, archiveCommand);
  await openBoard(page, project.id);
  await expect(page.getByTestId("renderer-card").filter({ hasText: ticket.title })).toBeVisible();
  await page.keyboard.press("Control+Shift+Y");
  await expect(page.getByText("Archive ticket failed", { exact: true })).toHaveCount(1);
  await expect(page.getByText(failure, { exact: true })).toHaveCount(1);
  expect(errors).toEqual([]);
  await test.info().attach("failure-report", {
    path: await page
      .screenshot({ path: test.info().outputPath("failure-report.png") })
      .then(() => test.info().outputPath("failure-report.png")),
    contentType: "image/png",
  });
});

test("an unconfirmed Implement ticket has one recovery entry after its dialog closes", async ({ page, request }) => {
  const project = await createProject(request);
  const ticket = await createPlannerTicket(request, apiBase, project.id, { content: "# Failed attempt" });
  await failCommand(page, "pstdio.planner.command.start-work");
  await openBoard(page, project.id);
  await page.getByTestId("renderer-card").filter({ hasText: ticket.title }).first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "Implement ticket", exact: true }).click();
  const dialog = page.getByRole("dialog").filter({ has: page.getByText("Implement ticket", { exact: true }) });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("Automatic", { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Run", exact: true }).click();
  await expect(dialog).toBeHidden();
  await page.locator('[data-status-bar-item="workbench.system-activity"]').click();
  const recovery = page.getByText("Prompt Studio couldn’t confirm whether the action went through.");
  await expect(recovery).toBeVisible();
  await expect(recovery).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Copy action details", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Review change", exact: true }).click();
  const details = page.getByRole("dialog", { name: "Recover changes" });
  await expect(details.getByRole("button", { name: "Copy action details", exact: true })).toBeVisible();
  await expect(details.getByRole("button", { name: "Discard attempt", exact: true })).toBeVisible();
  await expect(details.getByRole("button", { name: "Discard draft", exact: true })).toHaveCount(0);
  await test.info().attach("failure-report", {
    path: await page
      .screenshot({ path: test.info().outputPath("failure-report.png") })
      .then(() => test.info().outputPath("failure-report.png")),
    contentType: "image/png",
  });
});
