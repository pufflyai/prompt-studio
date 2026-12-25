import { folderProjectInput } from "../helpers/folder-project";
import { executePlannerCommand, type PlannerTicket } from "../helpers/planner-api";
import { expect, test } from "../scripts/playwright-test";
import { uiOrigin } from "../ui-server";

test("the built-in lane works without tag setup and clears a parent after its last child moves", async ({
  page,
  request,
}) => {
  const response = await request.post("/v1/projects", { data: folderProjectInput({ name: "Parent lane" }) });
  expect(response.ok()).toBe(true);
  const { id } = await response.json();
  const ticket = (title: string, parentId?: string) =>
    executePlannerCommand<PlannerTicket>(request, uiOrigin, id, "create-ticket", {
      title,
      statusId: "ready",
      parentId,
    });
  try {
    const parent = await ticket("Parent ticket");
    const child = await ticket("Child ticket", parent.id);
    const other = await ticket("Other ticket");
    await page.addInitScript(() => {
      if (window === window.top) localStorage.setItem("onboarding-complete", "true");
    });
    await page.goto(`/projects/${id}/extensions/pstdio.planner/tickets`);
    const display = page.getByRole("button", { name: "Display settings", exact: true });
    await display.click();
    await page.getByRole("button", { name: "Swimlanes None" }).click();
    await page.getByRole("menuitem", { name: "Extension lane", exact: true }).click();
    await display.click();
    const lane = page.getByRole("region", { name: "Board lane" });
    await lane.getByRole("button", { name: "Parent ticket", exact: true }).click();
    const cards = page.getByTestId("renderer-card");
    await expect(cards).toHaveCount(1);
    await expect(cards).toContainText(child.shorthand);
    await executePlannerCommand(request, uiOrigin, id, "update-ticket", { id: child.id, parent: other.id });
    await expect(lane.getByRole("button", { name: "Other ticket", exact: true })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    await expect(cards).toHaveCount(3);
  } finally {
    await request.delete(`/v1/projects/${id}`);
  }
});
