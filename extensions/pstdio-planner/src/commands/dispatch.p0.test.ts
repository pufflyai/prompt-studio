import { expect, test } from "bun:test";
import { fixture } from "./auto-build.fixture";
import { dispatchCommand, dispatchesCommand } from "./dispatch";
import { nextTicketsCommand } from "./next-tickets";

test("dispatch starts a ready ticket without Auto Build and records the dispatching session", async () => {
  const { ctx, storage, ticket } = await fixture(1);
  await storage.delete("auto-build");
  await storage.delete("auto-build-supervisor");
  const first = await ticket("First");
  const second = await ticket("Second");
  const next = await nextTicketsCommand.run(ctx, {});
  expect(next.enabled).toBe(false);
  expect(next.tickets.map(({ id }) => id)).toEqual([first.id, second.id]);
  expect(await dispatchCommand.run(ctx, { ticket: first.id, expectedAction: "repair" })).toEqual({
    decision: "wait",
    reason: "action-changed",
  });
  const started = await dispatchCommand.run(ctx, { ticket: first.id, sessionId: "caller" });
  expect(started).toMatchObject({ decision: "started", dispatchedBy: "caller" });
  expect(await dispatchCommand.run(ctx, { ticket: second.id })).toEqual({
    decision: "wait",
    reason: "capacity-full",
  });
  const { dispatches } = await dispatchesCommand.run(ctx, { sessionId: "caller" });
  expect(dispatches).toHaveLength(1);
  expect(dispatches[0]).toMatchObject({
    ticketId: first.id,
    workspaceId: (started as { workspaceId: string }).workspaceId,
  });
});
