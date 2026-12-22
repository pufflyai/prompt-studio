import { type APIRequestContext, expect, test } from "@playwright/test";
import { folderProjectInput } from "../helpers/folder-project";
import { createPlannerTicket, executePlannerCommand } from "../helpers/planner-api";
import { uiOrigin } from "../ui-server";

const setReactTickets = async (request: APIRequestContext, project: string, value: boolean) => {
  const { extensions } = await (await request.get(`${project}/extensions`)).json();
  const planner = extensions.find((extension: { extensionId: string }) => extension.extensionId === "pstdio.planner");

  const setting = await request.put(
    `${project}/extensions/${encodeURIComponent(planner.id)}/settings/tickets.reactBoard`,
    { data: { value } },
  );
  expect(setting.ok()).toBe(true);
};

// Both placements must be usable in the same project throughout rollout.
test("React Tickets reviews in place and preserves the native board", async ({ page, request }) => {
  test.setTimeout(120_000);
  const created = await request.post(`${uiOrigin}/v1/projects`, {
    data: folderProjectInput({ name: "React Tickets" }),
  });
  expect(created.ok()).toBe(true);
  const { id } = await created.json();
  const project = `${uiOrigin}/v1/projects/${id}`;
  try {
    for (const title of ["Verify release notes", "Decide on the rollout"]) {
      const ticket = await createPlannerTicket(request, uiOrigin, id, { content: `# ${title}` });
      await executePlannerCommand(request, uiOrigin, id, "request-review", {
        ticket: ticket.id,
        title: `Review ${title}`,
        instructions: "Describe the next step.",
        request: {
          kind: "decision",
          questions: [{ id: "plan", label: "Next step", required: true, input: { kind: "text" } }],
        },
      });
    }
    await page.addInitScript(() => {
      if (window.top === window) localStorage.setItem("onboarding-complete", "true");
    });
    const native = page.getByRole("option", { name: "Tickets", exact: true });
    const react = page.getByRole("option", { name: "Tickets (React)", exact: true });
    await setReactTickets(request, project, true);
    await page.goto(`/projects/${id}/`);
    await react.click();
    const board = page.frameLocator('[data-workbench-view="pstdio.planner.view.react-tickets"] iframe');
    const card = (name: string) => board.getByTestId("renderer-card").filter({ hasText: name }).first();
    const review = board.getByRole("button", { name: "Review in place" });
    await expect(review).toHaveAttribute("aria-pressed", "false");
    // The default Needs attention badge should open the form in this placement.
    await card("Decide on the rollout").getByRole("button", { name: "1 item needs attention" }).click();
    await expect(review).toHaveAttribute("aria-pressed", "true");
    const input = board.getByRole("textbox");
    await input.fill("Deploy in stages");
    await card("Verify release notes").click();
    await expect(input).toHaveValue("");
    await card("Decide on the rollout").click();
    await expect(input).toHaveValue("Deploy in stages");
    await board.getByRole("button", { name: "Submit answer" }).click();
    await expect(input).toHaveCount(0);
    await card("Decide on the rollout").getByRole("button", { name: "1 item resolved" }).click();
    await expect(board.getByText("Answered", { exact: true }).first()).toBeVisible();
    await expect(page).toHaveURL(/\/react-tickets$/);
    await review.click();
    await board.getByRole("button", { name: "Create row", exact: true }).first().click();
    const dialog = board.getByRole("dialog", { name: "New ticket", exact: true });
    await dialog.locator('[contenteditable="true"]').first().fill("Check the attached notes");
    await dialog.locator('input[type="file"]').setInputFiles({
      name: "notes.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("Review notes"),
    });
    const attached = page.waitForResponse((response) =>
      response.url().endsWith("pstdio.planner.command.attach-file/execute"),
    );
    await dialog.getByRole("button", { name: "Create ticket", exact: true }).click();
    const result = await (await attached).json();
    expect(result.outcome.status).toBe("success");
    expect(result.outcome.value.attachments).toContainEqual(expect.objectContaining({ name: "notes.txt" }));
    await native.click();
    await expect(
      page.getByTestId("renderer-card").filter({ hasText: "Check the attached notes" }).first(),
    ).toBeVisible();
    const original = page.getByTestId("renderer-card").filter({ hasText: "Decide on the rollout" }).first();
    await expect(original).toBeVisible();
    await setReactTickets(request, project, false);
    await page.reload();
    await expect(original).toBeVisible();
    await expect(react).toHaveCount(0);
  } finally {
    await request.delete(project);
  }
});

// A change outside the selected ticket can invalidate every continuation cursor.
test("a review on the second page stays open across another ticket's move", async ({ page, request }) => {
  test.setTimeout(150_000);
  const created = await request.post(`${uiOrigin}/v1/projects`, {
    data: folderProjectInput({ name: "Ticket review across pages" }),
  });
  expect(created.ok()).toBe(true);
  const { id } = await created.json();
  const project = `${uiOrigin}/v1/projects/${id}`;
  try {
    await setReactTickets(request, project, true);
    const ticket = await createPlannerTicket(request, uiOrigin, id, { content: "# Oldest ticket" });
    await executePlannerCommand(request, uiOrigin, id, "request-review", {
      ticket: ticket.id,
      title: "Review the oldest ticket",
      instructions: "Check the plan.",
      request: {
        kind: "decision",
        questions: [{ id: "plan", label: "Plan", required: true, input: { kind: "text" } }],
      },
    });
    const moved = await createPlannerTicket(request, uiOrigin, id, { content: "# Update elsewhere" });
    await executePlannerCommand(request, uiOrigin, id, "import-tickets", {
      tickets: Array.from({ length: 51 }, (_, index) => ({
        key: `t${index}`,
        title: `Ticket ${index}`,
        status: "Backlog",
      })),
    });
    await page.addInitScript(() => {
      if (window.top === window) localStorage.setItem("onboarding-complete", "true");
    });
    await page.goto(`/projects/${id}/extensions/pstdio.planner/react-tickets`);
    const board = page.frameLocator('[data-workbench-view="pstdio.planner.view.react-tickets"] iframe');
    const column = board.getByTestId("board-column-backlog");
    const badge = column.getByRole("button", { name: "1 item needs attention" });
    await expect(column.getByTestId("renderer-card").first()).toBeVisible({ timeout: 30000 });
    await expect
      .poll(
        async () => {
          await column.evaluate((element) => {
            for (const node of [element, ...element.querySelectorAll<HTMLElement>("*")])
              if (node.scrollHeight > node.clientHeight + 1 && getComputedStyle(node).overflowY !== "visible")
                node.scrollTop = node.scrollHeight;
          });
          return badge.isVisible();
        },
        { timeout: 25000 },
      )
      .toBe(true);
    await badge.click();
    const draft = board.getByRole("textbox");
    await draft.fill("Keep the selection");
    const reloaded = page.waitForResponse(async (response) => {
      if (
        !response.url().endsWith("pstdio.planner.command.tickets.details/execute") ||
        !response.request().postDataJSON().params.page.cursor
      )
        return false;
      return (await response.json()).outcome.status === "success";
    });
    await executePlannerCommand(request, uiOrigin, id, "tickets.move", {
      ticketId: moved.id,
      changes: { status: "ready" },
    });
    await reloaded;
    await expect(draft).toHaveValue("Keep the selection");
  } finally {
    await request.delete(project);
  }
});
