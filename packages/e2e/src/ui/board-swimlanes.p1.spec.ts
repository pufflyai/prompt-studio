import { expect, type Locator, test } from "@playwright/test";
import { folderProjectInput } from "../helpers/folder-project";
import { createPlannerTag, executePlannerCommand, getPlannerTicket, type PlannerTicket } from "../helpers/planner-api";
import { uiOrigin } from "../ui-server";

test("moving across saved swimlanes updates the destination tag, status and nested group", async ({
  page,
  request,
}) => {
  const response = await request.post("/v1/projects", { data: folderProjectInput({ name: "Swimlane moves" }) });
  expect(response.ok(), await response.text()).toBe(true);
  const { id } = await response.json();
  try {
    const track = await createPlannerTag(request, uiOrigin, id, {
      name: "Track",
      type: "single_select",
      options: [
        { name: "Web", color: "blue" },
        { name: "Mobile", color: "green" },
        { name: "Desktop", color: "purple" },
      ],
    });
    const [web, mobile, desktop] = track.options;
    const ticket = (title: string, statusId: string, tagIds: string[]) =>
      executePlannerCommand<PlannerTicket>(request, uiOrigin, id, "create-ticket", { title, statusId, tagIds });
    const source = await ticket("First card", "backlog", [web.id, "default-priority-low"]);
    await ticket("Second card", "ready", [mobile.id, "default-priority-high"]);
    const keep = await ticket("Keep low", "in-progress", [web.id, "default-priority-low"]);
    const viewsPath = `/v1/projects/${id}/boards/pstdio.planner.view.tickets/views`;
    const saved = await request.post(viewsPath, {
      data: {
        title: "Tracks",
        settings: { columnGrouping: "status", rowGrouping: "priority", swimlanes: { field: track.id } },
      },
    });
    expect(saved.ok(), await saved.text()).toBe(true);
    await page.addInitScript(() => localStorage.setItem("onboarding-complete", "true"));
    await page.goto(`/projects/${id}/extensions/pstdio.planner/tickets`);
    await page.getByRole("tab", { name: "Tracks" }).click();
    const lane = (name: string) => page.getByRole("region", { name, exact: true });
    const card = lane("Web").getByTestId("renderer-card").filter({ hasText: "First card" });
    await expect(card).toBeVisible();
    const toggle = lane("Web").getByRole("button", { name: /^Web/ });
    await toggle.click();
    await expect(card).toBeHidden();
    await expect(lane("Mobile").getByTestId("renderer-card")).toBeVisible();
    await toggle.click();
    const target = lane("Mobile").getByTestId("board-column-ready");
    const high = target.getByRole("button", { name: "High 1", exact: true });
    const moveTo = async (locator: Locator, bottom = false) => {
      const bounds = (await locator.boundingBox())!;
      // Chromium starts dragover on the move after entering a new target.
      const x = bounds.x + bounds.width / 2;
      const y = bounds.y + (bottom ? bounds.height - 10 : bounds.height / 2);
      await page.mouse.move(x - 1, y, { steps: 8 });
      await page.mouse.move(x, y);
    };
    const sourceCard = lane("Web").getByTestId("renderer-card").filter({ hasText: "Keep low" });
    await expect(sourceCard).toBeVisible();
    // Keep the open space below the group away from the board's auto-scroll edge.
    await lane("Web").evaluate((element) => element.scrollIntoView({ block: "start" }));
    await sourceCard.hover({ position: { x: 40, y: 18 } });
    await page.mouse.down();
    await moveTo(high);
    await expect(target).toHaveAttribute("data-drop-target", "group");
    await moveTo(target.getByTestId("renderer-card"));
    await expect(target.getByText(/Group · High|Keep current group/)).toHaveCount(0);
    await expect(target.locator("[data-drop-group]")).toHaveCount(2);
    const groupBorder = await target
      .locator("[data-drop-group]")
      .first()
      .evaluate((element) => getComputedStyle(element, "::before").borderTopColor);
    await page.screenshot({ path: test.info().outputPath("group.png") });
    await moveTo(target, true);
    await expect(target).toHaveAttribute("data-drop-target", "column");
    await expect(page.locator("[data-drop-group]")).toHaveCount(0);
    await expect(target).toHaveCSS("border-top-color", groupBorder);
    await expect(target).toHaveCSS("border-top-style", "solid");
    await expect(target.getByText(/Group · High|Keep current group/)).toHaveCount(0);
    await page.screenshot({ path: test.info().outputPath("column.png") });
    await page.mouse.up();
    await expect(page.locator("[data-drop-target]")).toHaveCount(0);
    await expect
      .poll(() => getPlannerTicket(request, uiOrigin, id, keep.id))
      .toMatchObject({
        statusId: "ready",
        tagIds: expect.arrayContaining([mobile.id, "default-priority-low"]),
      });
    await card.dragTo(high);
    await expect(target.getByTestId("renderer-card")).toHaveCount(3);
    await expect
      .poll(() => getPlannerTicket(request, uiOrigin, id, source.id))
      .toMatchObject({ statusId: "ready", tagIds: expect.arrayContaining([mobile.id, "default-priority-high"]) });
    await page.getByRole("button", { name: "Display settings" }).click();
    const handle = (name: string) => page.getByRole("button", { name: `Reorder ${name} lane`, exact: true });
    await expect(page.getByRole("button", { name: /^Lane [0-9]/ })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Remove Web lane" })).toBeInViewport({ ratio: 1 });
    await page.getByRole("button", { name: "Remove Desktop lane" }).click();
    await page.getByRole("button", { name: "Add Desktop lane" }).click();
    await handle("Web").dragTo(handle("Desktop"), { steps: 10 });
    await expect(page.getByRole("button", { name: /^Reorder .* lane$/ })).toHaveText(["Mobile", "Desktop", "Web"]);
    await page.getByRole("button", { name: "Display settings" }).click();
    await page.getByRole("button", { name: "Save view", exact: true }).click();
    await expect
      .poll(
        async () =>
          (await (await request.get(viewsPath)).json()).views.find((view: { title: string }) => view.title === "Tracks")
            ?.settings.swimlanes.values,
      )
      .toEqual([mobile.id, desktop.id, web.id]);
    await page.reload();
    await expect(page.getByRole("region", { name: /^(Web|Desktop|Mobile)$/ })).toHaveText([
      /^Mobile/,
      /^Desktop/,
      /^Web/,
    ]);
    await expect(target.getByTestId("renderer-card")).toHaveCount(3);
    await page.getByRole("button", { name: "Display settings" }).click();
    await page.getByRole("button", { name: "Swimlanes Track" }).click();
    await page.getByRole("menuitem", { name: "None", exact: true }).click();
    await expect(page.getByRole("button", { name: "Swimlanes None" })).toBeVisible();
    await expect(lane("Mobile")).toHaveCount(0);
    await expect(page.getByTestId("renderer-card")).toHaveCount(3);
  } finally {
    await request.delete(`/v1/projects/${id}`);
  }
});
