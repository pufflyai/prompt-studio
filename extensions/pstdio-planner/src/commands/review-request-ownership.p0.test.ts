import { expect, test } from "bun:test";
import { flushRequestActivity, recoverRequestActivity } from "../data/request-activity";
import { reviewRequestsCollection } from "../data/review-request-storage";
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
  const emit = f.ctx.events.emit;
  f.ctx.events.emit = (async (event: { id: string }, value: { requestId: string }) => {
    if (event.id === "request.activity") await flushRequestActivity(f.ctx, value.requestId);
    return emit(event as never, value as never);
  }) as typeof emit;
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

test("new requests keep the legacy revision placeholder for synced readers", async () => {
  const f = await ownedWork();
  const request = await requestReviewCommand.run(f.ctx, f.input);
  expect((await reviewRequestsCollection(f.ctx.storage).get(request.id))?.context).toMatchObject({
    attemptRevision: null,
  });
  expect(request.context).not.toHaveProperty("attemptRevision");
});

test("opening a saved legacy code-review request resumes its original conversation", async () => {
  const f = await ownedWork();
  const request = await requestReviewCommand.run(f.ctx, f.input);
  f.ctx.sessions.get = async (id) =>
    sessionRecord({
      id,
      title: "Legacy reviewer",
      status: "completed",
      anchors_json: [
        { type: "planner-review", id: "legacy-review", metadata: { ticketId: f.input.ticket, phase: "review" } },
      ],
    });
  await openReviewRequestCommand.run(f.ctx, { requestId: request.id });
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

test("recovers missing request history after a transient Activity failure without duplicates", async () => {
  const f = await ownedWork();
  const publish = f.ctx.activity.publish;
  let available = false;
  f.ctx.activity.publish = (...args) => {
    if (!available) throw new Error("Activity offline");
    return publish(...args);
  };
  const request = await requestReviewCommand.run(f.ctx, f.input);
  await openReviewRequestCommand.run(f.ctx, { requestId: request.id });
  await cancelReviewRequestCommand.run(f.ctx, { requestId: request.id, reason: "Superseded" });
  expect(await f.feed()).toEqual([]);

  available = true;
  await recoverRequestActivity(f.ctx);
  await recoverRequestActivity(f.ctx);
  const entries = await f.feed();
  expect(entries).toHaveLength(2);
  expect(entries.some(({ body }) => body.startsWith("opened request"))).toBe(true);
  expect(entries.some(({ body }) => body.startsWith("withdrew request"))).toBe(true);
});
