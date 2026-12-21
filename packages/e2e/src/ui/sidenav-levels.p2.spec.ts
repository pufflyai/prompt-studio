import { folderProjectInput } from "../helpers/folder-project";
import { createPlannerTicket } from "../helpers/planner-api";
import { nativePublicTextEditor } from "../helpers/verify-public-text-editor";
import { expect, test } from "../scripts/session-test";
import { uiOrigin } from "../ui-server";
import { openTicketInMain } from "./helpers/open-ticket-in-main";
import { leaveSidenavLevel, openSidenavPanelMenu } from "./helpers/sidenav-navigation";

// Cold project/tool setup precedes the complete navigation and note-projection journey.
test.setTimeout(120_000);

test("Notes and Sidenav levels keep rows users pinned to the header", async ({ page, request }) => {
  const response = await request.post(`${uiOrigin}/v1/projects`, {
    data: folderProjectInput({ name: "Sidenav levels" }),
  });
  expect(response.ok()).toBe(true);
  const project = await response.json();
  const ticket = await createPlannerTicket(request, uiOrigin, project.id, { content: "Sidenav level ticket" });
  const noteResponse = await request.post(
    `${uiOrigin}/v1/projects/${project.id}/extensions/commands/pstdio.notes.command.notes.create/execute`,
    { data: { params: { title: "Existing note" }, source: "api" } },
  );
  expect(noteResponse.ok()).toBe(true);
  expect((await noteResponse.json()).outcome.status).toBe("success");
  const sessionResponse = await request.post(`${uiOrigin}/v1/sessions`, {
    data: {
      project_id: project.id,
      title: "Level session",
      prompt: "Level session",
      agent: "pstdio.workbench-fixture.harness.fake",
    },
  });
  expect(sessionResponse.ok()).toBe(true);
  await page.addInitScript((projectId: string) => {
    localStorage.setItem("onboarding-complete", "true");
    localStorage.setItem("dashboard-wb2:selected-project:global", projectId);
    localStorage.setItem("selected-agent", "pstdio.workbench-fixture.harness.fake");
  }, project.id);
  await page.goto(`/projects/${project.id}`);
  const sidenav = page.locator('[data-workbench-region="sidenav"]');
  const row = (name: string) => sidenav.getByRole("option", { name, exact: true });

  // Users pin a project row by dragging it into the header.
  const source = row("Tickets");
  const target = row("Home");
  const targetList = sidenav
    .getByRole("listbox")
    .filter({ has: page.getByRole("option", { name: "Home", exact: true }) });
  const headerRows = targetList.getByRole("option");
  await source.hover();
  const from = (await source.boundingBox())!;
  const to = (await target.boundingBox())!;
  await page.mouse.move(from.x + 40, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + 40, from.y + from.height / 2 + 8, { steps: 4 });
  await page.mouse.move(to.x + 40, to.y + to.height * 0.25, {
    steps: 12,
  });
  // Home moves down one row to make room for Tickets before the pointer is released.
  await expect.poll(async () => (await target.boundingBox())!.y - to.y).toBeGreaterThanOrEqual(from.height - 1);
  await page.mouse.up();
  await expect(headerRows).toHaveText(["Search", "Tickets", "Home"]);
  // dnd-kit swallows clicks for 50ms after a drop so the drop is not also a click; a person never clicks that fast.
  await page.waitForTimeout(100);

  await row("Notes").click();
  await expect(row("Sessions")).toBeVisible();
  await expect(headerRows).toHaveText(["Search", "Tickets", "Home"]);
  await sidenav.getByText("Notes", { exact: true }).hover();
  const navReads: string[] = [];
  const trackNotes = (req: import("@playwright/test").Request) => {
    if (req.url().includes("pstdio.notes.view.note-list.tree.body/execute")) navReads.push(req.url());
  };
  page.on("request", trackNotes);
  const editor = nativePublicTextEditor(page);
  try {
    await sidenav.getByRole("button", { name: "New note", exact: true }).click();
    await expect(row("New note")).toBeVisible();
    await expect(editor).toHaveAttribute("contenteditable", "true");
    expect(navReads).toHaveLength(1);
  } finally {
    page.off("request", trackNotes);
  }
  await editor.fill("Level note");
  await expect(row("Level note")).toBeVisible({ timeout: 15_000 });
  // Individual notes are data; the Notes collection can be hidden from the customize menu.
  await openSidenavPanelMenu(page);
  await page.getByRole("menuitem", { name: "Hide/show items" }).click();
  await expect(page.getByRole("button", { name: "Hide Notes", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /^(Hide|Show) Level note$/ })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await row("Level note").click();
  await expect(row("Level note")).toHaveAttribute("aria-selected", "true");
  await page.reload();
  await expect(row("Level note")).toBeVisible();
  await expect(headerRows).toHaveText(["Search", "Tickets", "Home"]);

  await row("Tickets").click();
  await expect(page).toHaveURL(/\/tickets$/);
  await expect(row("Tickets")).toHaveAttribute("aria-selected", "true");
  await row("Sessions").click();
  const widget = page.locator('[data-workbench-panel="side"]');
  await expect(widget.getByText("Today", { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/tickets$/);
  await widget.getByRole("option", { name: "Level session", exact: true }).click();
  await expect(page).toHaveURL(/\/extensions\/pstdio\.session-browser\/conversation\?resource=/);
  const sessionUrl = page.url();
  await expect(headerRows).toHaveText(["Search", "Tickets", "Home"]);
  await row("Search").click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");

  // Closing the list keeps the conversation open in Main.
  await page.getByRole("button", { name: "Close Sessions", exact: true }).click();
  await expect(page).toHaveURL(sessionUrl);
  await expect(row("Sessions")).toBeVisible();

  await row("Tickets").click();
  await openTicketInMain(page, page.getByTestId("renderer-card").filter({ hasText: ticket.title }).first());
  await expect(page).toHaveURL(/\/extensions\/pstdio\.planner\/ticket\?resource=/);
  const ticketUrl = page.url();
  await expect(sidenav.getByRole("option", { name: new RegExp(`^${ticket.shorthand} `) })).toBeVisible();
  await expect(headerRows).toHaveText(["Search", "Tickets", "Home"]);
  await expect(sidenav.getByRole("button", { name: "Help", exact: true })).toBeVisible();
  await expect(row("Settings")).toBeVisible();
  await leaveSidenavLevel(page);
  await expect(page).toHaveURL(ticketUrl);
  await expect(row("Sessions")).toBeVisible();
});
