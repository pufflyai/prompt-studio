import { expect, test } from "@playwright/test";
import { folderProjectInput } from "../helpers/folder-project";
import { createPlannerTicket, executePlannerCommand } from "../helpers/planner-api";
import { uiOrigin } from "../ui-server";

test("returning to the timeline after creating a ticket refreshes without a closed-viewer error", async ({
  page,
  request,
}) => {
  // Critical risk: a retained timeline must refresh after ticket creation without a failed background read.
  const created = await request.post(`${uiOrigin}/v1/projects`, {
    data: folderProjectInput({ name: "Timeline navigation" }),
  });
  expect(created.ok()).toBe(true);
  const { id } = await created.json();
  try {
    await page.addInitScript(() => {
      if (window !== window.top) return;
      localStorage.setItem("onboarding-complete", "true");
      const errors: string[] = [];
      Object.assign(window, { timelineViewerErrors: errors });
      new MutationObserver(() => {
        const message = "The calling viewer is no longer open";
        if (document.body?.textContent?.includes(message)) errors.push(message);
      }).observe(document, { subtree: true, childList: true, characterData: true });
    });
    await page.setViewportSize({ width: 1440, height: 1000 });
    const timelinePath = `/projects/${id}/extensions/pstdio.planner/ticket-timeline`;
    await page.goto(`/projects/${id}`);
    const sidenav = page.locator('[data-workbench-region="sidenav"]');
    const ticketsEntry = sidenav.getByRole("option", { name: "Tickets", exact: true });
    const timelineEntry = sidenav.getByRole("option", { name: "Project Timeline", exact: true });
    await ticketsEntry.click({ button: "right" });
    await page.getByRole("menuitem", { name: "Hide/show items", exact: true }).click();
    const planning = page.getByRole("dialog", { name: "Hide/show items" }).getByRole("list", {
      name: "Project Planning",
      exact: true,
    });
    const showTimeline = planning.getByRole("button", { name: "Show Project Timeline", exact: true });
    await expect(showTimeline).toBeVisible();
    await expect(timelineEntry).toHaveCount(0);
    await showTimeline.click();
    await page.keyboard.press("Escape");
    await expect(timelineEntry).toBeVisible();
    await page.reload();
    await timelineEntry.click();
    await expect(page).toHaveURL(timelinePath);
    const timeline = page.frameLocator('iframe[title="Project Timeline"]');
    await expect(
      page
        .frameLocator('iframe[title="Timeline actions"]:visible')
        .getByRole("button", { name: "Auto Build", exact: true }),
    ).toBeVisible();
    await page.getByRole("option", { name: "Tickets", exact: true }).click();
    await page.getByRole("button", { name: "Create row", exact: true }).first().click();
    const form = page.getByRole("dialog").last();
    await form.locator('[contenteditable="true"]').first().fill("Created before returning to the timeline");
    await form.getByRole("button", { name: "Create ticket", exact: true }).click();
    await expect(form).toBeHidden();
    await page.getByRole("button", { name: "Back to project", exact: true }).click();
    await timelineEntry.click();
    await expect(timeline.getByText("Created before returning to the timeline", { exact: true })).toBeVisible();
    await expect(page.getByText("The calling viewer is no longer open", { exact: true })).toHaveCount(0);
    expect(await page.evaluate(() => Reflect.get(window, "timelineViewerErrors"))).toEqual([]);
  } finally {
    await request.delete(`${uiOrigin}/v1/projects/${id}`);
  }
});

test("a Timeline drop moves immediately and restores the saved position on rejection", async ({ page, request }) => {
  const created = await request.post(`${uiOrigin}/v1/projects`, {
    data: folderProjectInput({ name: "Timeline moves" }),
  });
  await expect(created).toBeOK();
  const { id } = await created.json();
  const command = <T>(name: string, params: Record<string, unknown> = {}) =>
    executePlannerCommand<T>(request, uiOrigin, id, name, params);
  try {
    const first = await command<{ id: string }>("timeline.deadline.create", {
      name: "First milestone",
      date: "2030-01-10",
    });
    const second = await command<{ id: string }>("timeline.deadline.create", {
      name: "Second milestone",
      date: "2030-02-10",
    });
    const ticket = await createPlannerTicket(request, uiOrigin, id, { content: "Moving ticket" });
    const anchor = await createPlannerTicket(request, uiOrigin, id, { content: "Destination ticket" });
    await command("timeline.plan.move", { ticket: ticket.id, deadline: first.id });
    await command("timeline.plan.move", { ticket: anchor.id, deadline: second.id });
    await page.addInitScript(() => {
      if (window === window.top) localStorage.setItem("onboarding-complete", "true");
    });
    await page.setViewportSize({ width: 1440, height: 980 });
    await page.goto(`/projects/${id}/extensions/pstdio.planner/ticket-timeline`);
    const timeline = page.frameLocator('iframe[title="Project Timeline"]');
    const source = timeline.getByTestId("renderer-card").filter({ hasText: ticket.title });
    const target = timeline.getByTestId("renderer-card").filter({ hasText: anchor.title });
    const secondHeading = timeline.getByText("Second milestone", { exact: true });
    const inSecond = async () => ((await source.boundingBox())?.y ?? 0) > ((await secondHeading.boundingBox())?.y ?? 0);
    await expect(source).toBeVisible();
    await expect(target).toBeVisible();
    expect(await inSecond()).toBe(false);

    const moveCommand = "pstdio.planner.command.timeline.plan.move";
    const moveRoute = `**/extensions/commands/${moveCommand}/execute`;
    for (const reject of [true, false]) {
      let release!: () => void;
      const pending = new Promise<void>((resolve) => {
        release = resolve;
      });
      await page.route(moveRoute, async (route) => {
        await pending;
        if (reject) {
          await route.fulfill({
            json: {
              commandId: moveCommand,
              extensionId: "pstdio.planner",
              outcome: {
                ok: false,
                status: "rejected",
                code: "unavailable",
                reason: "Move could not save",
                error: { message: "Move could not save" },
                notices: [],
              },
            },
          });
        } else {
          await route.continue();
        }
      });
      const sent = page.waitForRequest(moveRoute);
      const reply = page.waitForResponse(moveRoute);
      try {
        await source.dragTo(target);
        await sent;
        // The request is still held. The drop must be visible before any reply or project event.
        await expect.poll(inSecond).toBe(true);
      } finally {
        release();
      }
      expect((await (await reply).json()).outcome.ok).toBe(!reject);
      await expect.poll(inSecond).toBe(!reject);
      await page.unroute(moveRoute);
    }
    await page.reload();
    await expect(source).toBeVisible();
    await expect.poll(inSecond).toBe(true);
  } finally {
    await request.delete(`${uiOrigin}/v1/projects/${id}`);
  }
});

test("Planner settings creates a track and milestone that appear in the Timeline", async ({ page, request }) => {
  const created = await request.post(`${uiOrigin}/v1/projects`, {
    data: folderProjectInput({ name: "Timeline settings" }),
  });
  await expect(created).toBeOK();
  const { id } = await created.json();
  try {
    await page.addInitScript(() => {
      if (window === window.top) localStorage.setItem("onboarding-complete", "true");
    });
    await page.setViewportSize({ width: 1440, height: 980 });
    await page.goto(`/projects/${id}/extensions/pstdio.planner/ticket-timeline`);
    const timeline = page.frameLocator('iframe[title="Project Timeline"]');
    await expect(timeline.getByText("Unscheduled", { exact: true })).toBeVisible();
    await page.getByRole("option", { name: "Settings", exact: true }).click();
    const settings = page.getByRole("dialog").last();
    await settings.getByRole("option", { name: "Tracks and milestones", exact: true }).click();
    const panel = settings.frameLocator('iframe[title="Tracks and milestones"]');
    await panel.getByRole("button", { name: "Add track", exact: true }).click();
    await panel.getByRole("textbox", { name: "Feature track name" }).fill("Release work");
    const trackRoute = "**/extensions/commands/pstdio.planner.command.timeline.track.create/execute";
    let releaseTrack!: () => void;
    const trackPending = new Promise<void>((resolve) => {
      releaseTrack = resolve;
    });
    await page.route(trackRoute, async (route) => {
      await trackPending;
      await route.continue();
    });
    const trackSent = page.waitForRequest(trackRoute);
    const trackReply = page.waitForResponse(trackRoute);
    try {
      await panel.getByRole("button", { name: "Create track", exact: true }).click();
      await trackSent;
      await panel.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).click();
      await panel.getByRole("button", { name: "Add milestone", exact: true }).click();
      await panel.getByLabel("Date", { exact: true }).fill("2030-02-10");
      await panel.getByRole("textbox", { name: "Name (optional)", exact: true }).fill("Release");
    } finally {
      releaseTrack();
    }
    expect((await (await trackReply).json()).outcome.ok).toBe(true);
    const milestone = panel.getByRole("dialog", { name: "New milestone", exact: true });
    await expect(milestone.getByRole("textbox", { name: "Name (optional)", exact: true })).toHaveValue("Release");
    await milestone.getByRole("button", { name: "Add milestone", exact: true }).click();
    await expect(panel.getByRole("dialog")).toBeHidden();
    await settings.getByRole("button", { name: /^Close / }).click();
    await expect(timeline.getByText("Release work", { exact: true })).toBeVisible();
    await expect(timeline.getByText("Release", { exact: true })).toBeVisible();
  } finally {
    await request.delete(`${uiOrigin}/v1/projects/${id}`);
  }
});

test("Auto Build stays in the timeline header and opens a host dialog after a panel move", async ({
  page,
  request,
}) => {
  // Critical risk: header webviews must not clip the configuration dialog or lose their owner when moved.
  const created = await request.post(`${uiOrigin}/v1/projects`, {
    data: folderProjectInput({ name: "Timeline header" }),
  });
  expect(created.ok()).toBe(true);
  const { id } = await created.json();
  try {
    await page.addInitScript(() => localStorage.setItem("onboarding-complete", "true"));
    await page.setViewportSize({ width: 1440, height: 700 });
    const path = `/projects/${id}/extensions/pstdio.planner/ticket-timeline`;
    await page.goto(path);
    const main = page.locator('[data-workbench-panel="main"]');
    const actions = main
      .locator('[data-workbench-panel-header="main"]')
      .frameLocator('iframe[title="Timeline actions"]');
    await actions.getByRole("button", { name: "Auto Build", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Auto Build", exact: true });
    await expect(dialog).toBeVisible();
    const form = dialog.frameLocator('iframe[title="Auto Build"]');
    await expect(form.getByText("Eligible tickets", { exact: true })).toBeVisible();
    await expect(form.getByRole("button", { name: "About Auto Build", exact: true })).toBeVisible();
    await form.locator('[contenteditable="true"]').first().fill("Evaluate header contributions");
    await expect(form.getByRole("button", { name: "Cancel", exact: true })).toBeVisible();
    await form.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(path);
    await main.locator('[data-workbench-panel-header="main"]').click({ button: "right" });
    await page.getByRole("menuitem", { name: "Move to Side", exact: true }).click();
    const side = page.locator('[data-workbench-panel="side"]');
    await page
      .locator('[data-workbench-header-panel="side"]')
      .frameLocator('iframe[title="Timeline actions"]:visible')
      .getByRole("button", { name: "Auto Build", exact: true })
      .click();
    await expect(dialog).toBeVisible();
    await expect(form.getByText("Eligible tickets", { exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(side.getByRole("tab", { name: "Project Timeline", exact: true })).toBeVisible();
  } finally {
    await request.delete(`${uiOrigin}/v1/projects/${id}`);
  }
});
