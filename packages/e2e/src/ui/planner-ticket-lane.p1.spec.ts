import { folderProjectInput } from "../helpers/folder-project";
import { createPlannerTag, executePlannerCommand, type PlannerTag, type PlannerTicket } from "../helpers/planner-api";
import { expect, test } from "../scripts/playwright-test";
import { uiOrigin } from "../ui-server";

test("selecting a parent by a custom tag narrows the Tickets board to its direct children", async ({
  page,
  request,
}) => {
  const created = await request.post("/v1/projects", {
    data: folderProjectInput({ name: "Parent-ticket lane journey" }),
  });
  expect(created.ok()).toBe(true);
  const { id } = await created.json();
  const command = <T>(name: string, params: Record<string, unknown> = {}) =>
    executePlannerCommand<T>(request, uiOrigin, id, name, params);
  const ticket = (title: string, statusId: string, extra: Record<string, unknown> = {}) =>
    command<PlannerTicket>("create-ticket", { title, statusId, ...extra });
  try {
    const level = await createPlannerTag(request, uiOrigin, id, {
      name: "Planning level",
      type: "single_select",
      options: [{ name: "Initiative", color: "blue" }],
    });
    const optionId = level.options[0]!.id;
    const alpha = await ticket("Alpha", "ready", { tagIds: [optionId] });
    const bravo = await ticket("Bravo", "ready");
    const empty = await ticket("Empty initiative", "blocked", { tagIds: [optionId] });
    const { tags } = await command<{ tags: PlannerTag[] }>("ticket-tag.read");
    const high = tags
      .find((tag) => tag.id === "default-priority")!
      .options.find((option) => option.name === "High")!.id;
    const child = (title: string, status: string, parentId: string) =>
      ticket(title, status, { parentId, tagIds: [high] });
    const early = await child("First child", "ready", alpha.id);
    // Newest-first ordering places this direct child outside the ordinary first page.
    for (let i = 0; i < 51; i++) await ticket(`Unrelated ${i}`, "ready", { tagIds: [high] });
    const late = await child("Second child", "in-progress", alpha.id);
    await child("Grandchild", "ready", early.id);
    await ticket("Dependency only", "ready", { dependsOn: [alpha.id], tagIds: [high] });
    await ticket("Lower priority child", "ready", { parentId: alpha.id });
    const inventory = await (await request.get(`/v1/projects/${id}/extensions`)).json();
    const instance = inventory.extensions.find(
      (entry: { extensionId: string }) => entry.extensionId === "pstdio.planner",
    );
    const extensionPath = `/v1/projects/${id}/extensions/${instance.id}`;
    const setting = await request.put(`${extensionPath}/settings/tickets.parentLaneOption`, {
      data: { value: optionId },
    });
    expect(setting.ok(), await setting.text()).toBe(true);
    await page.addInitScript(() => {
      if (window === window.top) localStorage.setItem("onboarding-complete", "true");
    });
    await page.goto(`/projects/${id}/extensions/pstdio.planner/tickets`);
    const lane = page.getByRole("region", { name: "Board lane" });
    await expect(lane).toHaveCount(0);
    const display = page.getByRole("button", { name: "Display settings", exact: true });
    await display.click();
    await page.getByRole("button", { name: "Swimlanes None", exact: true }).click();
    await page.getByRole("menuitem", { name: "Extension lane", exact: true }).click();
    await display.click();
    const pick = (title: string) => lane.getByRole("button", { name: title, exact: true });
    await expect(pick("Alpha")).toHaveAttribute("aria-pressed", "false", { timeout: 60_000 });
    await command("set-ticket-attribute", { rowId: bravo.id, attributeId: level.id, value: optionId });
    await expect(pick("Bravo")).toBeVisible();
    await page.getByRole("button", { name: "Filter", exact: true }).click();
    await page
      .getByTestId("filter-property-column")
      .getByRole("button", { name: /Priority/ })
      .click();
    await page.getByRole("checkbox", { name: "High", exact: true }).click();
    await page.keyboard.press("Escape");
    await pick("Alpha").click();
    const cards = page.getByTestId("renderer-card");
    await expect(cards).toHaveCount(2);
    await page.getByRole("button", { name: "Search this view" }).click();
    const search = page.getByRole("textbox", { name: "Search this view" });
    await search.fill("First child");
    await expect(page.getByText("1 of 2", { exact: true })).toBeVisible();
    await search.press("Escape");
    for (const [status, item] of [
      ["ready", early],
      ["in-progress", late],
    ] as const) {
      const column = page.getByTestId(`board-column-${status}`);
      await expect(column.getByTestId("renderer-card")).toContainText(item.shorthand);
      await expect(column.getByText("1", { exact: true })).toBeVisible();
    }
    await lane.getByRole("button", { name: "Details for Bravo" }).click();
    await expect(lane.getByText("Sub-tickets · 0")).toBeVisible();
    await expect(pick("Alpha")).toHaveAttribute("aria-pressed", "true");
    await command("update-ticket", { id: alpha.id, statusId: "done" });
    await expect(
      lane.getByTestId("lane-column-done").getByRole("button", { name: "Alpha", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await command("update-ticket", { id: late.id, parent: bravo.id });
    await expect(cards).toHaveCount(1);
    await expect(cards).toContainText(early.shorthand);
    await lane.getByRole("button", { name: "Clear Alpha filter" }).click();
    await expect(page.getByRole("group", { name: "Priority filter" })).toBeVisible();
    await pick("Empty initiative").click();
    await expect(cards).toHaveCount(0);
    await command("delete-ticket", { id: empty.id });
    await expect(pick("Empty initiative")).toHaveCount(0);
    await expect(cards.first()).toBeVisible();
    await pick("Alpha").click();
    await display.click();
    await page.getByRole("button", { name: "Swimlanes Extension lane" }).click();
    await page.getByRole("menuitem", { name: "None", exact: true }).click();
    await expect(lane).toHaveCount(0);
    await expect(cards.filter({ hasText: late.title })).toBeVisible();
    expect((await command<PlannerTicket>("get-ticket", { id: early.id })).parentId).toBe(alpha.id);
    expect((await command<PlannerTicket>("get-ticket", { id: late.id })).parentId).toBe(bravo.id);
    expect((await command<PlannerTicket>("get-ticket", { id: alpha.id })).tagIds).toContain(optionId);
    await page.getByRole("button", { name: "Swimlanes None" }).click();
    await page.getByRole("menuitem", { name: "Extension lane", exact: true }).click();
    await display.click();
    await expect(pick("Alpha")).toHaveAttribute("aria-pressed", "false", { timeout: 60_000 });
    expect(
      (await command<{ tags: PlannerTag[] }>("ticket-tag.read")).tags
        .find((tag) => tag.id === level.id)
        ?.options.filter((option) => option.name === "Initiative")
        .map((option) => option.id),
    ).toEqual([optionId]);
    await pick("Alpha").click();
    await command("ticket-tag.update", { tagId: level.id, name: "Scope" });
    await command("ticket-tag.update-option", { tagId: level.id, optionId, name: "Program" });
    await expect(pick("Alpha")).toHaveAttribute("aria-pressed", "true");
    await expect(cards).toContainText(early.shorthand);
    await command("ticket-tag.delete-option", { tagId: level.id, optionId });
    await expect(pick("Alpha")).toHaveCount(0);
    await expect(cards.filter({ hasText: late.title })).toBeVisible();
    await expect(page.getByRole("group", { name: "Priority filter" })).toBeVisible();
  } finally {
    await request.delete(`/v1/projects/${id}`);
  }
});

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
