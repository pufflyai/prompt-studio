import { expect, test } from "bun:test";
import { makeCommandArgs } from "../commands/command-context.fixture";
import { createTicketCommand } from "../commands/create-ticket";
import { setTicketAttributeCommand } from "../commands/set-ticket-attribute";
import { assignMilestoneCommand } from "../milestones/assign-milestone";
import { createDeadlineCommand, deleteDeadlineCommand } from "../milestones/deadline-commands";
import { plannerStorage } from "./planner-storage.fixture";
import { runTicketsQuery } from "./query.fixture";
import { putTicket } from "./ticket-context.fixture";
import { readWorkflowStatuses, usableWorkflowStatuses } from "./workflow-statuses";

test("ticket properties expose milestone, date, progress, and attention", async () => {
  const storage = plannerStorage();
  const [ctx] = makeCommandArgs({ storage, params: {} });
  const milestone = (await createDeadlineCommand.run(ctx, { date: "2000-01-01", name: "Past release" }))!;
  const completed = await createTicketCommand.run(ctx, { content: "# Completed release work", statusId: "done" });
  const open = await createTicketCommand.run(ctx, { content: "# Waiting for release", statusId: "ready" });
  await assignMilestoneCommand.run(ctx, { ticket: completed.id, deadline: milestone.id });
  const query = await runTicketsQuery({
    storage,
    resources: ctx.resources,
    projectId: ctx.projectId,
    workflow: usableWorkflowStatuses(await readWorkflowStatuses(ctx)),
  });
  expect(query.attributes?.find((attribute) => attribute.id === "milestone")?.type).toMatchObject({
    kind: "enum",
    options: expect.arrayContaining([{ value: milestone.id, label: "Past release", icon: "calendar" }]),
  });
  expect(query.rows.find((row) => row.id === completed.id)?.attributes).toMatchObject({
    milestone: milestone.id,
    milestoneDate: "2000-01-01",
    milestoneState: "completed-past",
    needsAttention: "no",
  });
  expect(query.rows.find((row) => row.id === open.id)?.attributes).toMatchObject({
    milestone: "",
    milestoneState: "unscheduled",
  });
  await assignMilestoneCommand.run(ctx, { ticket: open.id, deadline: milestone.id });
  const next = await runTicketsQuery({
    storage,
    resources: ctx.resources,
    projectId: ctx.projectId,
    workflow: usableWorkflowStatuses(await readWorkflowStatuses(ctx)),
  });
  expect(next.rows.find((row) => row.id === open.id)?.attributes).toMatchObject({
    milestoneState: "open",
    needsAttention: "yes",
  });
  await deleteDeadlineCommand.run(ctx, { deadline: milestone.id });
  expect(
    (
      await runTicketsQuery({
        storage,
        resources: ctx.resources,
        projectId: ctx.projectId,
        workflow: usableWorkflowStatuses(await readWorkflowStatuses(ctx)),
      })
    ).rows.every((row) => row.attributes.milestone === ""),
  ).toBe(true);
});

test("ticket inline milestone edits save the milestone without adding tag ids", async () => {
  const storage = plannerStorage();
  const [ctx] = makeCommandArgs({ storage, params: {} });
  const milestone = (await createDeadlineCommand.run(ctx, { date: "2030-01-01", name: "Release" }))!;
  const ticket = await createTicketCommand.run(ctx, {
    content: "# Ticket created on either board",
    attributes: { priority: "default-priority-high" },
  });
  await setTicketAttributeCommand.run(ctx, { rowId: ticket.id, attributeId: "milestone", value: milestone.id });
  expect(ticket.tagIds).toEqual(["default-priority-high"]);
  expect(
    (
      await runTicketsQuery({
        storage,
        resources: ctx.resources,
        projectId: ctx.projectId,
        workflow: usableWorkflowStatuses(await readWorkflowStatuses(ctx)),
      })
    ).rows.find((row) => row.id === ticket.id)?.attributes.milestone,
  ).toBe(milestone.id);
  await setTicketAttributeCommand.run(ctx, { rowId: ticket.id, attributeId: "milestone", value: "" });
  expect(
    (
      await runTicketsQuery({
        storage,
        resources: ctx.resources,
        projectId: ctx.projectId,
        workflow: usableWorkflowStatuses(await readWorkflowStatuses(ctx)),
      })
    ).rows.find((row) => row.id === ticket.id)?.attributes.milestone,
  ).toBe("");
  await setTicketAttributeCommand.run(ctx, { rowId: ticket.id, attributeId: "milestone", value: milestone.id });
  expect(
    (
      await runTicketsQuery({
        storage,
        resources: ctx.resources,
        projectId: ctx.projectId,
        workflow: usableWorkflowStatuses(await readWorkflowStatuses(ctx)),
      })
    ).rows.find((row) => row.id === ticket.id)?.attributes.milestone,
  ).toBe(milestone.id);
});

test("archived work does not change the active milestone progress", async () => {
  const storage = plannerStorage();
  const [ctx] = makeCommandArgs({ storage, params: {} });
  const milestone = (await createDeadlineCommand.run(ctx, { date: "2000-01-01", name: "Released" }))!;
  const done = await createTicketCommand.run(ctx, { content: "# Shipped", statusId: "done" });
  const archived = await createTicketCommand.run(ctx, { content: "# Abandoned" });
  await assignMilestoneCommand.run(ctx, { ticket: done.id, deadline: milestone.id });
  await assignMilestoneCommand.run(ctx, { ticket: archived.id, deadline: milestone.id });
  await putTicket(storage, { ...archived, archived: true });
  const query = await runTicketsQuery({
    storage,
    resources: ctx.resources,
    projectId: ctx.projectId,
    workflow: usableWorkflowStatuses(await readWorkflowStatuses(ctx)),
  });
  expect(query.rows.find((row) => row.id === done.id)?.attributes.milestoneState).toBe("completed-past");
  expect(query.rows.find((row) => row.id === archived.id)?.attributes).toMatchObject({
    milestone: "",
    milestoneDate: null,
    milestoneState: "unscheduled",
  });
});
