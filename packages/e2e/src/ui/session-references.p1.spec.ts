import { createPlannerTicket } from "../helpers/planner-api";
import { openSessionsInOneSidePanelTab } from "../helpers/session-side-panel";
import { expect, test } from "../scripts/session-test";
import { uiOrigin } from "../ui-server";

test("choosing a # reference keeps chat focus and links only after send", async ({ page, request }) => {
  const { sessions, project } = await openSessionsInOneSidePanelTab(page, request, "Chat references");
  const ticket = await createPlannerTicket(request, uiOrigin, project.id, { content: "# Restore keyboard focus" });
  const side = page.locator('[data-workbench-region="side"]');
  const editor = side.getByTestId("content-editable").last();
  const additions: string[][] = [];
  page.on("request", (req) => {
    if (req.url().endsWith("/resource-anchors/add")) {
      const { resource, anchors } = req.postDataJSON();
      additions.push([resource.id, ...anchors.map((target: { id: string }) => target.id)]);
    }
  });
  await editor.pressSequentially("Compare #Sess");
  await page.getByRole("option", { name: "Session A", exact: true }).click();
  await expect(editor).toBeFocused();
  await expect(editor).toContainText("#Session-A");
  expect(additions).toEqual([]);
  await editor.pressSequentially(` and #${ticket.shorthand}.`);
  await editor.press("Enter");
  await expect.poll(() => additions).toEqual([[sessions[1]!.id, sessions[0]!.id, ticket.id]]);
  await expect(side.getByRole("button", { name: `#${ticket.shorthand}`, exact: true }).first()).toBeVisible();
  await expect(side.getByRole("button", { name: "#Session-A", exact: true }).first()).toBeVisible();
});
