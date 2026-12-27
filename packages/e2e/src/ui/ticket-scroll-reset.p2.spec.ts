import { folderProjectInput } from "../helpers/folder-project";
import { createPlannerTicket, createPlannerTicketFile, getPlannerTicketStatuses } from "../helpers/planner-api";
import { expect, test } from "../scripts/session-test";
import { uiOrigin as apiBase } from "../ui-server";
import { openTicketPageInMain, openTicketPanel } from "./helpers/open-ticket-in-main";

const deleteAllProjects = async (request: import("@playwright/test").APIRequestContext) => {
  const res = await request.get(`${apiBase}/v1/projects/query`);
  expect(res.ok()).toBe(true);

  const projects = (await res.json()).items as { id: string }[];
  for (const project of projects) {
    await request.delete(`${apiBase}/v1/projects/${project.id}`);
  }
};

const createProjectViaApi = async (
  request: import("@playwright/test").APIRequestContext,
  name: string,
  folderPath?: string,
) => {
  const res = await request.post(`${apiBase}/v1/projects`, { data: folderProjectInput({ name }, folderPath) });
  expect(res.ok()).toBe(true);
  return (await res.json()) as { id: string; name: string };
};

const bypassOnboarding = async (page: import("@playwright/test").Page, projectId: string) => {
  await page.addInitScript((selectedProjectId) => {
    localStorage.setItem("onboarding-complete", "true");
    localStorage.setItem("selected-agent", "pstdio.workbench-fixture.harness.fake");
    localStorage.setItem("dashboard-wb2:selected-project:global", selectedProjectId);
  }, projectId);
};

const longMarkdown = (label: string) =>
  Array.from({ length: 120 }, (_, index) => `${label} line ${String(index + 1).padStart(3, "0")}`).join("\n\n");

const visibleEditorLine = async (page: import("@playwright/test").Page) =>
  page
    .locator('[role="textbox"]:visible')
    .first()
    .evaluate((element) => {
      if (!(element instanceof HTMLElement)) throw new Error("The document editor is not an HTML element");
      let viewport: HTMLElement | null = null;
      let current: HTMLElement | null = element;
      while (current) {
        if (
          ["auto", "scroll"].includes(getComputedStyle(current).overflowY) &&
          current.scrollHeight > current.clientHeight + 1
        )
          viewport = current;
        current = current.parentElement;
      }
      if (!viewport) throw new Error("Scroll viewport not found");
      const bounds = viewport.getBoundingClientRect();
      const line = [...element.querySelectorAll("p")].find((paragraph) => {
        const rect = paragraph.getBoundingClientRect();
        return rect.top >= bounds.top && rect.bottom <= bounds.bottom;
      });
      if (!line?.textContent) throw new Error("No readable line in the editor viewport");
      return line.textContent;
    });

const expectEditorLine = async (page: import("@playwright/test").Page, line: string) =>
  expect(page.locator('[role="textbox"]:visible').first().getByText(line, { exact: true })).toBeInViewport();

const editorScrollTop = async (page: import("@playwright/test").Page) => {
  const editor = page.locator('[role="textbox"]:visible').first();
  await expect(editor).toBeVisible();
  return editor.evaluate((element) => {
    if (!(element instanceof HTMLElement)) throw new Error("The document editor is not an HTML element");
    const ancestors: HTMLElement[] = [];
    let current: HTMLElement | null = element;
    while (current) {
      ancestors.push(current);
      current = current.parentElement;
    }
    const scrollableAncestors = ancestors.filter((ancestor) => {
      const overflowY = getComputedStyle(ancestor).overflowY;
      return ancestor.scrollHeight > ancestor.clientHeight && ["auto", "scroll", "overlay"].includes(overflowY);
    });
    const scrollOwner = scrollableAncestors.at(-1);
    return scrollOwner?.scrollTop ?? 0;
  });
};

const scrollEditor = async (page: import("@playwright/test").Page, fraction: number) => {
  const editor = page.locator('[role="textbox"]:visible').first();
  await expect(editor).toBeVisible();
  await editor.evaluate((element, fraction) => {
    if (!(element instanceof HTMLElement)) throw new Error("The document editor is not an HTML element");
    const ancestors: HTMLElement[] = [];
    let current: HTMLElement | null = element;
    while (current) {
      ancestors.push(current);
      current = current.parentElement;
    }
    const scrollableAncestors = ancestors.filter((ancestor) => {
      const overflowY = getComputedStyle(ancestor).overflowY;
      return ancestor.scrollHeight > ancestor.clientHeight && ["auto", "scroll", "overlay"].includes(overflowY);
    });
    const scrollOwner = scrollableAncestors.at(-1);
    if (!scrollOwner) throw new Error("Scroll viewport not found");
    scrollOwner.scrollTop = (scrollOwner.scrollHeight - scrollOwner.clientHeight) * fraction;
  }, fraction);
};

test("restores markdown scroll when returning to a retained ticket or file", async ({ page, request }) => {
  await deleteAllProjects(request);
  const project = await createProjectViaApi(request, "Ticket Scroll Reset Project");
  const statuses = await getPlannerTicketStatuses(request, apiBase, project.id);
  const defaultStatus = statuses.find((status) => status.isDefault) ?? statuses[0];
  expect(defaultStatus).toBeTruthy();

  const ticket = await createPlannerTicket(request, apiBase, project.id, {
    content: longMarkdown("ticket-scroll-reset"),
    statusId: defaultStatus!.id,
  });
  await createPlannerTicketFile(request, apiBase, project.id, ticket.id, {
    name: "scroll-proof.md",
    content: longMarkdown("file-scroll-reset"),
  });
  await bypassOnboarding(page, project.id);
  await page.goto("/");
  await page.getByRole("option", { name: "Tickets", exact: true }).click();

  const card = page.getByTestId("renderer-card").filter({ hasText: ticket.title }).first();
  await expect(card).toBeVisible({ timeout: 15_000 });
  await openTicketPageInMain(page, request, project.id, ticket.id);

  await expect(page.locator('[role="textbox"]:visible').first()).toContainText("ticket-scroll-reset line 001");
  // Different offsets prove each retained document owns its scroll position.
  await scrollEditor(page, 0.5);
  await expect.poll(() => editorScrollTop(page)).toBeGreaterThan(0);
  const ticketScroll = await editorScrollTop(page);
  const ticketLine = await visibleEditorLine(page);

  await openTicketPanel(page);
  const fileRow = page.getByRole("option", { name: "scroll-proof" });
  await expect(fileRow).toBeVisible({ timeout: 15_000 });
  await fileRow.click();
  await expect(page.locator('[role="textbox"]:visible').first()).toContainText("file-scroll-reset line 001");
  await expect.poll(() => editorScrollTop(page)).toBe(0);
  await scrollEditor(page, 1);
  await expect.poll(() => editorScrollTop(page)).toBeGreaterThan(0);
  const fileScroll = await editorScrollTop(page);
  const fileLine = await visibleEditorLine(page);
  expect(fileScroll).toBeGreaterThan(ticketScroll);

  // The panel on a file leads back to its ticket.
  await openTicketPanel(page);
  await expect(fileRow).toHaveAttribute("aria-selected", "true");
  const ticketRow = page.getByRole("option", {
    name: new RegExp(ticket.shorthand),
  });
  await ticketRow.click();
  await expect(ticketRow).toHaveCount(0);
  await expect(page.locator('[role="textbox"]:visible').first()).toContainText("ticket-scroll-reset line 001");

  await expectEditorLine(page, ticketLine);
  await openTicketPanel(page);
  await fileRow.click();
  await expectEditorLine(page, fileLine);

  await page.getByRole("option", { name: "Pages", exact: true }).click();
  await expect(
    page
      .frameLocator('iframe[title="Pages"]:visible')
      .getByText("Your first artifact starts with an idea", { exact: true }),
  ).toBeVisible();
  await page.getByRole("option", { name: "Tickets", exact: true }).click();
  await openTicketPageInMain(page, request, project.id, ticket.id);
  await expectEditorLine(page, ticketLine);
  await openTicketPanel(page);
  await fileRow.click();
  await expectEditorLine(page, fileLine);
});
