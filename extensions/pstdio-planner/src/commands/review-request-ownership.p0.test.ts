import { expect, test } from "bun:test";
import { fixture } from "./project.fixture";
import {
  cancelReviewRequestCommand,
  openReviewRequestCommand,
  readReviewRequestCommand,
  requestReviewCommand,
} from "./review-requests";
import { sessionRecord } from "./session-record.fixture";

async function ownedWork() {
  const f = await fixture();
  const ticket = await f.ticket("Repair the stack");
  const followups: string[] = [];
  f.ctx.sessions.get = async (id) =>
    sessionRecord({ id, title: "Owner", status: "completed", anchors_json: [{ type: "ticket", id: ticket.id }] });
  f.ctx.sessions.create = async () => {
    throw new Error("Do not replace the owning session.");
  };
  f.ctx.sessions.addAnchors = async () => {};
  f.ctx.sessions.followup = async ({ sessionId }) => {
    followups.push(sessionId);
  };
  const input = {
    ticket: ticket.id,
    workspaceId: "workspace-1",
    sessionId: "owner-session",
    title: "Resolve the conflict",
    instructions: "Choose the required behavior.",
    request: { kind: "task" as const },
  };
  const feed = async () => {
    const page = await f.ctx.activity.query({
      resource: { projectId: f.ctx.projectId, extensionId: f.ctx.extensionId, type: "ticket", id: ticket.id },
    });
    // Request entries are Planner changes, not discussions waiting to be resolved.
    expect(page.unresolved).toBe(0);
    return page.items.filter((item) => item.kind === "change");
  };
  return { ...f, input, followups, feed };
}

test("a request resumes the ticket's owning session only when opened", async () => {
  const f = await ownedWork();
  const request = await requestReviewCommand.run(f.ctx, f.input);
  expect(request.context.sessionId).toBeNull();
  expect(f.followups).toEqual([]);

  await openReviewRequestCommand.run(f.ctx, { requestId: request.id });
  const opened = await readReviewRequestCommand.run(f.ctx, { requestId: request.id });
  expect(opened.context.sessionId).toBe(f.input.sessionId);
  expect(f.followups).toEqual([f.input.sessionId]);
});

test("opening and withdrawing a request add entries to the ticket's Activity", async () => {
  const f = await ownedWork();
  const request = await requestReviewCommand.run(f.ctx, f.input);
  expect((await f.feed()).map(({ body }) => body)).toEqual([
    `opened request "Resolve the conflict" (${request.id}). Read it with pst pstdio.planner review-requests read --request-id ${request.id}`,
  ]);

  await cancelReviewRequestCommand.run(f.ctx, { requestId: request.id, reason: "Superseded" });
  const bodies = (await f.feed()).map(({ body }) => body);
  expect(bodies).toHaveLength(2);
  expect(bodies[0]).toBe('withdrew request "Resolve the conflict": Superseded');
});
