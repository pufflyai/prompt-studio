import { expect, test } from "bun:test";
import { createMemoryActivity, createMemoryStorage } from "@pstdio/sdk/testing";
import { makeCommandContext } from "../commands/command-context.fixture";
import { createTicketCommand } from "../commands/create-ticket";
import { migrateAttempts } from "./migrate-attempts";

test("summarizes each ticket's attempts in Activity and removes attempt and Auto Build records", async () => {
  const storage = createMemoryStorage();
  const activity = createMemoryActivity();
  const ctx = makeCommandContext({ storage, params: {}, overrides: { activity } });
  const ticket = await createTicketCommand.run(ctx, { title: "Migrated" });
  const attempts = storage.collection<Record<string, unknown>>("planner-attempts");
  await attempts.put("ws-1", {
    ticketId: ticket.id,
    workspaceShorthand: "WS-1",
    revisions: [{ revision: 2, baseSha: "aaa", headSha: "bbb", reviews: [{ verdict: "passed" }] }],
  });
  await attempts.put("ws-2", { ticketId: "removed-ticket", workspaceShorthand: "WS-2", revisions: [] });
  await storage.collection("planner-review-threads").put("thread", { ticketId: ticket.id });
  await storage.set("auto-build", { enabled: true });
  await storage.set("auto-build-supervisor", { sessionId: "supervisor" });
  const supervisor = storage.scope({ type: "auto-build-supervisor", id: "supervisor" });
  await supervisor.collection("dispatches").put("ws-1", { workspaceId: "ws-1" });
  await supervisor.collection("pull-request-notifications").put("ws-1", { evidenceKey: "pr" });

  await migrateAttempts(ctx);
  await migrateAttempts(ctx);

  const page = await activity.query({
    resource: { projectId: ctx.projectId, extensionId: ctx.extensionId, type: "ticket", id: ticket.id },
  });
  const comments = page.items.filter(({ kind }) => kind === "comment");
  expect(comments).toHaveLength(1);
  expect(comments[0]!.body).toContain("- WS-1: revision 2, base `aaa`, head `bbb`, review passed");
  expect(await attempts.get("ws-1")).toBeUndefined();
  expect(await attempts.get("ws-2")).toBeUndefined();
  expect(await storage.collection("planner-review-threads").get("thread")).toBeUndefined();
  expect(await storage.get("auto-build")).toBeUndefined();
  expect(await storage.get("auto-build-supervisor")).toBeUndefined();
  expect(await supervisor.collection("dispatches").get("ws-1")).toBeUndefined();
  expect(await supervisor.collection("pull-request-notifications").get("ws-1")).toBeUndefined();
});
