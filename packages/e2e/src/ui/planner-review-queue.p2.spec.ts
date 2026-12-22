import { expect, test } from "@playwright/test";
import { folderProjectInput } from "../helpers/folder-project";
import { createPlannerTicket, executePlannerCommand } from "../helpers/planner-api";
import { uiOrigin } from "../ui-server";

// Critical flow: editing another ticket must not erase a draft or strand keyboard focus after an answer.
test("Review Queue preserves drafts and advances to the next ticket without leaving the queue", async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  const created = await request.post(`${uiOrigin}/v1/projects`, { data: folderProjectInput({ name: "Review queue" }) });
  expect(created.ok()).toBe(true);
  const { id } = await created.json();
  try {
    for (const name of ["Server changes", "Client changes"]) {
      const ticket = await createPlannerTicket(request, uiOrigin, id, { content: `# ${name}` });
      await executePlannerCommand(request, uiOrigin, id, "request-review", {
        ticket: ticket.id,
        title: `Review ${name}`,
        instructions: "Describe the next step.",
        request: {
          kind: "decision",
          questions: [{ id: "plan", label: "Next step", required: true, input: { kind: "text" } }],
        },
      });
      if (name === "Server changes") {
        await executePlannerCommand(request, uiOrigin, id, "request-review", {
          ticket: ticket.id,
          title: "Verify rollout",
          instructions: "Confirm the rollout plan.",
          request: { kind: "task" },
        });
      }
    }
    await page.addInitScript(() => {
      if (window.top === window) localStorage.setItem("onboarding-complete", "true");
    });
    await page.goto(`/projects/${id}/`);
    const board = page.getByRole("option", { name: "Tickets", exact: true });
    await board.click();
    await expect(page.getByTestId("renderer-card").filter({ hasText: "Server changes" }).first()).toBeVisible();
    const detailReads: Record<string, unknown>[] = [];
    page.on("request", (req) => {
      if (req.url().endsWith("review-requests.list/execute")) detailReads.push(req.postDataJSON().params);
    });
    await page.route(
      /pstdio\.planner\.command\.tickets\.page\/execute$/,
      (route) => route.fulfill({ status: 409, json: { message: "Unable to load reviews" } }),
      { times: 1 },
    );
    await page.getByRole("option", { name: "Review Queue", exact: true }).click();
    const queue = page.frameLocator('iframe[title="Review Queue"]');
    const client = queue.getByRole("button", { name: /Client changes/ });
    const server = queue.getByRole("button", { name: /Server changes/ });
    const input = queue.getByRole("textbox");
    const submit = queue.getByRole("button", { name: "Submit answer" });
    const readError = queue.getByRole("alert");
    await expect(readError).toBeVisible();
    await expect(readError.getByRole("button", { name: "Dismiss" })).toHaveCount(0);
    await readError.getByRole("button", { name: "Retry" }).click();
    await expect(client).toBeVisible();
    expect(detailReads).toEqual([]);
    await client.press("Enter");
    await input.fill("Ship the client");
    expect(detailReads).toEqual([expect.objectContaining({ openOnly: true })]);
    await server.press("Enter");
    await expect(input).toHaveValue("");
    await client.press("Enter");
    await expect(input).toHaveValue("Ship the client");
    // Refuse the first save, then retry from a narrow placement.
    await page.route(
      /pstdio\.planner\.command\.review\/execute$/,
      (route) => route.fulfill({ status: 409, json: { message: "Unable to save" } }),
      { times: 1 },
    );
    await submit.press("Enter");
    await expect(queue.getByRole("alert")).toBeVisible();
    await expect(input).toHaveValue("Ship the client");
    const viewport = page.viewportSize()!;
    await page.setViewportSize({ width: 740, height: 850 });
    await expect(queue.getByRole("navigation")).toBeVisible();
    await expect(input).toBeVisible();
    expect(await queue.locator("body").evaluate((body) => body.scrollWidth <= body.clientWidth)).toBe(true);
    await submit.press("Enter");
    await expect(client).toHaveCount(0);
    await expect(server).toHaveAttribute("aria-pressed", "true");
    await expect(queue.getByRole("region", { name: "Ticket decisions" })).toBeFocused();
    await input.fill("Ship the server");
    await submit.press("Enter");
    await expect(server).toHaveAttribute("aria-pressed", "true");
    await queue.getByRole("button", { name: "Confirm completed" }).press("Enter");
    await expect(queue.getByText("No pending reviews")).toBeVisible();
    await expect(page).toHaveURL(/\/review-queue$/);
    await page.setViewportSize(viewport);
    await board.click();
    await expect(page.getByTestId("renderer-card").filter({ hasText: "Client changes" }).first()).toBeVisible();
  } finally {
    await request.delete(`${uiOrigin}/v1/projects/${id}`);
  }
});
