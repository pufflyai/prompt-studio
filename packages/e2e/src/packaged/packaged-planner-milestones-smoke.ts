import { expect } from "bun:test";
import { commandRunner, configurePlannerWorkflow, type PackagedPlanner } from "./packaged-planner-helpers";
import { expectPackagedPlannerMoves } from "./packaged-planner-moves-smoke";

export async function expectPackagedPlannerMilestones(input: PackagedPlanner) {
  const { metadata } = input;
  expect(metadata.pages).toContainEqual(
    expect.objectContaining({
      extensionId: "pstdio.planner",
      localId: "ticket-requests",
      path: "ticket-requests",
    }),
  );
  expect(metadata.pages).not.toContainEqual(
    expect.objectContaining({ extensionId: "pstdio.planner", localId: "timeline" }),
  );
  const planningView = metadata.views.find(
    (view) => view.extensionId === "pstdio.planner" && view.localId === "planning-navigation",
  );
  expect(planningView?.body.kind).toBe("tree");
  expect(metadata.navigationTrees).toContainEqual(
    expect.objectContaining({
      extensionId: "pstdio.planner",
      owner: expect.objectContaining({ kind: "mode", id: "project" }),
      slot: "content",
      view: expect.objectContaining({ kind: "view", extensionId: "pstdio.planner", id: "planning-navigation" }),
    }),
  );
  const execute = commandRunner(input);
  await configurePlannerWorkflow(execute);
  await expectAgentOwnedStatus(execute);
  const deadline = await execute("timeline.deadline.create", { date: "2026-10-15", name: "Preview" });
  const ticket = await execute("create-ticket", { content: "# Milestone smoke ticket\n\nShared Planner body" });
  expect(ticket).toMatchObject({ title: "Milestone smoke ticket" });
  expect(await execute("timeline.plan.move", { ticket: ticket.id, deadline: deadline.id })).toEqual({
    ticketId: ticket.id,
    deadlineId: deadline.id,
  });
  const waiting = await execute("create-ticket", {
    content: "# Waiting for the smoke prerequisite",
    dependsOn: [ticket.id],
  });
  const attention = async () => {
    const query = await execute("query-tickets", {});
    return (id: string) => query.rows.find((row: { id: string }) => row.id === id).attributes.needsAttention;
  };
  expect((await attention())(waiting.id)).toBe("yes");
  await execute("update-ticket", { id: ticket.id, status: "Done" });
  expect((await attention())(waiting.id)).toBe("no");
  const tickets = await execute("read-tickets", {});
  expect(tickets.tickets).toContainEqual(expect.objectContaining({ id: ticket.id }));
  await expectSharedMilestoneProperties(execute, ticket.id, deadline.id);
  await expectReviewRequests(execute);
  await expectPackagedPlannerMoves(input);
}

async function expectSharedMilestoneProperties(execute: Execute, ticketId: string, deadlineId: string) {
  const query = await execute("query-tickets", {});
  expect(query.attributes).toContainEqual(
    expect.objectContaining({ id: "milestone", filterable: true, displayable: true }),
  );
  expect(query.rows.find((row: { id: string }) => row.id === ticketId).attributes).toMatchObject({
    milestone: deadlineId,
    milestoneDate: "2026-10-15",
  });
  await execute("set-ticket-attribute", { rowId: ticketId, attributeId: "milestone", value: "" });
  const moved = await execute("query-tickets", {});
  expect(moved.rows.find((row: { id: string }) => row.id === ticketId).attributes).toMatchObject({
    milestone: "",
    milestoneState: "unscheduled",
  });
  await execute("set-ticket-attribute", { rowId: ticketId, attributeId: "milestone", value: deadlineId });
}

type Execute = ReturnType<typeof commandRunner>;

async function expectAgentOwnedStatus(execute: Execute) {
  const ticket = await execute("create-ticket", { content: "# Live implementation status", status: "Todo" });
  await execute("start-work", {
    ticket: ticket.id,
    agent: { harnessId: "pstdio.workbench-fixture.harness.fake" },
  });
  const query = await execute("query-tickets", {});
  expect(query.rows).toContainEqual(
    expect.objectContaining({ id: ticket.id, attributes: expect.objectContaining({ status: ticket.statusId }) }),
  );
}

// Review requests start from empty storage; answering one request must not hide another.
async function expectReviewRequests(execute: Execute) {
  const ticket = await execute("create-ticket", { content: "# Review request smoke" });
  const reviewAttributes = async () =>
    (await execute("query-tickets", {})).rows.find((entry: { id: string }) => entry.id === ticket.id).attributes;
  const handoff = await execute("request-review", {
    ticket: ticket.id,
    title: "Approve the revision",
    instructions: "Select or merge it.",
    request: {
      kind: "decision",
      questions: [{ id: "result", label: "Result", required: true, input: { kind: "text" } }],
    },
  });
  const task = await execute("request-review", {
    ticket: ticket.id,
    title: "Check the preview",
    instructions: "Confirm its layout.",
    request: { kind: "task" },
  });
  const decision = await execute("request-review", {
    ticket: ticket.id,
    title: "Choose platforms",
    instructions: "Pick the release platforms.",
    request: {
      kind: "decision",
      questions: [
        {
          id: "platforms",
          label: "Platforms",
          required: true,
          input: {
            kind: "multiple-choice",
            options: [
              { id: "mac", label: "macOS" },
              { id: "win", label: "Windows" },
            ],
          },
        },
      ],
    },
  });
  await execute("set-ticket-tags", { rowId: ticket.id, tagIds: [] });
  expect(await execute("review-requests.list", { ticket: ticket.id, openOnly: true })).toMatchObject({
    requests: expect.arrayContaining([expect.objectContaining({ id: task.id })]),
  });
  for (const request of [handoff, task, decision]) {
    expect(request).toMatchObject({ state: "open", context: { sessionId: null } });
  }

  await execute("review", { requestId: task.id, response: { confirmed: true } });
  await execute("review", { requestId: decision.id, response: { answers: { platforms: ["mac", "win"] } } });
  await execute("review", { requestId: decision.id, response: { answers: { platforms: ["win"] } } });
  expect(await execute("review-requests.read", { requestId: decision.id })).toMatchObject({
    state: "answered",
    context: { sessionId: null },
    outcome: { response: { answers: { platforms: ["win"] } } },
  });
  const conversation = await execute("review-requests.open", { requestId: decision.id });
  expect(conversation).toMatchObject({ type: "session", id: expect.any(String) });
  expect(await execute("review-requests.open", { requestId: decision.id })).toEqual(conversation);
  expect(await execute("review-requests.read", { requestId: decision.id })).toMatchObject({
    state: "answered",
    context: { sessionId: conversation.id },
    outcome: { response: { answers: { platforms: ["win"] } } },
  });
  const mixed = await reviewAttributes();
  expect(mixed).toMatchObject({ needsAttention: "yes", reviewRequests: "requested" });
  expect(mixed.reviewRequestItems).toMatchObject([
    {
      label: "1",
      icon: "message-circle-warning",
      color: "orange",
      action: { kind: "panel", panel: { kind: "page-slot", page: { id: "tickets" }, id: "needs-attention" } },
    },
  ]);
  const tree = await execute("ticket-files.tree.body", {
    renderer: { rendererId: "pstdio.planner.view.ticket-files", resource: { type: "ticket", id: ticket.id } },
  });
  expect(tree[0].nodes.find((node: { id: string }) => node.id === "review-requests")).toMatchObject({
    icon: "message-circle-warning",
    badge: { label: "1", color: "orange" },
  });
  expect(await execute("review-requests.list", { ticket: ticket.id, openOnly: true })).toMatchObject({
    requests: [{ id: handoff.id }],
  });

  await execute("review-requests.cancel", { requestId: handoff.id, reason: "Superseded by a new revision." });
  expect(await reviewAttributes()).toMatchObject({ reviewRequests: "answered" });
  const settled = await execute("review-requests.read", { requestId: decision.id });
  expect(settled).toMatchObject({ state: "answered", outcomeText: "Platforms: Windows" });
  expect((await reviewAttributes()).reviewRequestItems).toMatchObject([{ label: "3", color: "green" }]);
}
