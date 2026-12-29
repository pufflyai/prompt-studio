import { rmSync } from "node:fs";
import { folderProjectInput } from "../helpers/folder-project";
import { expect, test } from "../scripts/session-test";
import { uiOrigin } from "../ui-server";
import { expectResourceMenuItems } from "./helpers/resource-actions";
import { createAttemptWithSessionViaApi, createGitRepo, createTicketViaApi } from "./helpers/workspace-session-attempt";

test("ticket resource badges keep keyboard navigation after a linked session is removed", async ({ page, request }) => {
  const folder = createGitRepo("pstdio-linked-navigation-", "Linked resource navigation");
  let projectId: string | undefined;
  try {
    const created = await request.post(`${uiOrigin}/v1/projects`, { data: folderProjectInput({}, folder) });
    expect(created.ok()).toBe(true);
    projectId = (await created.json()).id;
    const ticket = await createTicketViaApi(request, uiOrigin, projectId!, "Linked resource navigation");
    const attempt = await createAttemptWithSessionViaApi(request, uiOrigin, projectId!, ticket.id, "Run ticket");
    const session = await (await request.get(`${uiOrigin}/v1/sessions/${attempt.session.id}`)).json();
    await page.addInitScript(() => localStorage.setItem("onboarding-complete", "true"));
    const board = `/projects/${projectId}/extensions/pstdio.planner/tickets`;
    await page.goto(board);
    const card = page.getByTestId("renderer-card").filter({ hasText: "Linked resource navigation" });
    const sessionBadge = card.getByRole("button", {
      name: `pstdio · ${session.title} · Session status: completed`,
      exact: true,
    });
    await expect(sessionBadge).toBeVisible();
    await sessionBadge.focus();
    // The preview watches exactly the linked session.
    const sessionWatched = page.waitForRequest(
      (sent) =>
        sent.method() === "POST" &&
        sent.url().endsWith("/subscriptions") &&
        sent.postDataJSON()?.command?.body?.resource?.id === attempt.session.id,
    );
    await page.keyboard.press("Enter");
    // Linked resources preview in Side and keep the board in Main.
    const sideTabs = page.locator('[data-workbench-panel-header="side"]');
    await expect(sideTabs.getByRole("tab", { name: session.title, exact: true })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await sessionWatched;
    await expect(page).toHaveURL(new URL(board, uiOrigin).href);

    await page.goto(board);
    const removed = await request.delete(`${uiOrigin}/v1/sessions/${attempt.session.id}`);
    expect(removed.ok()).toBe(true);
    await expect(card.getByTestId("collection-badge")).toHaveCount(1);
    await card.getByRole("button", { name: `pstdio · ${attempt.workspace.workspace_shorthand}`, exact: true }).focus();
    // The preview's file tree reads exactly the linked workspace.
    const workspaceTree = page.waitForRequest(
      (sent) =>
        sent.url().includes("file-tree.tree.body/execute") && (sent.postData() ?? "").includes(attempt.workspace.id),
    );
    await page.keyboard.press("Space");
    // The tab of the workspace opens on Files and carries the workspace actions.
    const workspaceTab = sideTabs.getByRole("tab", { name: attempt.workspace.workspace_shorthand, exact: true });
    await expect(workspaceTab).toHaveAttribute("aria-selected", "true");
    await expect(page).toHaveURL(new URL(board, uiOrigin).href);
    await workspaceTab.click({ button: "right" });
    await expectResourceMenuItems(page, ["Open terminal", "Rename workspace", "Delete workspace"]);
    await page.keyboard.press("Escape");
    await workspaceTree;
  } finally {
    try {
      if (projectId) await request.delete(`${uiOrigin}/v1/projects/${projectId}`);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  }
});
