import { folderProjectInput } from "../helpers/folder-project";
import { executePlannerCommand } from "../helpers/planner-api";
import { expect, test } from "../scripts/session-test";
import { uiOrigin as apiBase } from "../ui-server";

const BACKLOG_TICKETS = 160;
// Done tickets are imported first, so the first page shows cards in the column being archived.
const DONE_TICKETS = 20;

// The column renders only the cards near its viewport, so scroll its own scroller to the end.
const scrollToEnd = async (column: import("@playwright/test").Locator) => {
  // Opening another column's menu can scroll the board sideways; bring this column back first.
  await column.scrollIntoViewIfNeeded();
  await column.evaluate((element) => {
    for (const node of [element, ...element.querySelectorAll<HTMLElement>("*")])
      if (node.scrollHeight > node.clientHeight + 1 && getComputedStyle(node).overflowY !== "visible")
        node.scrollTop = node.scrollHeight;
  });
};

// Risk: after Archive all, a board read that fails leaves the archive unconfirmed. The board then
// stopped loading its remaining tickets until the window was reloaded.
test("the board keeps loading tickets after Archive all cannot be confirmed", async ({ page, request }) => {
  test.slow();
  const response = await request.post(`${apiBase}/v1/projects`, {
    data: folderProjectInput({ name: "Board paging after Archive all" }),
  });
  expect(response.ok()).toBe(true);
  const project = (await response.json()) as { id: string };
  await executePlannerCommand(request, apiBase, project.id, "import-tickets", {
    tickets: [
      ...Array.from({ length: DONE_TICKETS }, (_, index) => ({
        key: `done-${index}`,
        title: `Done ticket ${index}`,
        status: "Done",
      })),
      ...Array.from({ length: BACKLOG_TICKETS }, (_, index) => ({
        key: `backlog-${index}`,
        title: `Backlog ticket ${index}`,
        status: "Backlog",
      })),
    ],
  });

  // Hold the next board page so Archive all lands while it loads, then drop board reads,
  // as when the connection closes.
  let holding = false;
  let failing = false;
  const held: Array<() => void> = [];
  await page.route(/\/extensions\/commands\/pstdio\.planner\.view\.tickets\.kanban\.query\/execute/, async (route) => {
    // Only a continuation page carries a cursor.
    if (holding && /"cursor":"/.test(route.request().postData() ?? ""))
      await new Promise<void>((resolve) => held.push(resolve));
    if (failing) return route.abort("connectionclosed");
    await route.continue();
  });

  await page.addInitScript((projectId: string) => {
    localStorage.setItem("onboarding-complete", "true");
    localStorage.setItem("dashboard-wb2:selected-project:global", projectId);
  }, project.id);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/projects/${project.id}/extensions/pstdio.planner/tickets`);
  const backlog = page.getByTestId("board-column-backlog");
  const done = page.getByTestId("board-column-done");
  await expect(backlog.getByTestId("renderer-card").first()).toBeVisible({ timeout: 30_000 });
  await expect(done.getByTestId("renderer-card").first()).toBeVisible();

  holding = true;
  await scrollToEnd(backlog);
  await expect.poll(() => held.length, { timeout: 15_000 }).toBeGreaterThan(0);

  failing = true;
  await page.getByRole("button", { name: "Column actions for Done" }).click();
  await page.getByRole("menuitem", { name: "Archive all" }).click();
  holding = false;
  for (const release of held.splice(0)) release();

  // The archive was saved but the board could not read it back, so its projection hides Done.
  await expect(done.getByTestId("renderer-card")).toHaveCount(0, { timeout: 30_000 });
  // The notices popover can repeat the title displayed by the activity indicator.
  const activity = page.getByRole("button", { name: "System activity", exact: true });
  await expect(activity.getByText("Archive column", { exact: true })).toBeVisible({ timeout: 30_000 });
  failing = false;

  await expect
    .poll(
      async () => {
        await scrollToEnd(backlog);
        return backlog.getByText(`Backlog ticket ${BACKLOG_TICKETS - 1}`, { exact: true }).count();
      },
      { timeout: 60_000, intervals: [1_000] },
    )
    .toBe(1);
  await expect(done.getByTestId("renderer-card")).toHaveCount(0);
});
