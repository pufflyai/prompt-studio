import { expect, test } from "bun:test";
import { createMemoryActivity, createMemoryStorage } from "@pstdio/sdk/testing";
import { makeCommandContext } from "../commands/command-context.fixture";
import { createTicketCommand } from "../commands/create-ticket";
import { migrateAttempts } from "./migrate-attempts";
import { ticketRecords } from "./ticket-records";

test("summarizes each ticket's attempts in Activity and removes attempt and Auto Build records", async () => {
  const storage = createMemoryStorage();
  const activity = createMemoryActivity();
  const ctx = makeCommandContext({ storage, params: {}, overrides: { activity } });
  const ticket = await createTicketCommand.run(ctx, { title: "Migrated" });
  const removed = await createTicketCommand.run(ctx, { title: "Removed" });
  await ticketRecords(storage).delete(removed.id);
  const attempts = storage.collection<Record<string, unknown>>("planner-attempts");
  await attempts.put("ws-1", {
    ticketId: ticket.id,
    workspaceShorthand: "WS-1",
    revisions: [{ revision: 2, baseSha: "aaa", headSha: "bbb", reviews: [{ verdict: "passed" }] }],
  });
  await attempts.put("ws-2", { ticketId: removed.id, workspaceShorthand: "WS-2", revisions: [] });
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
  expect(page.unresolved).toBe(0);
  const comments = page.items.filter(({ kind }) => kind === "change");
  expect(comments).toHaveLength(1);
  expect(comments[0]!.body).toContain("WS-1 revision 2, base aaa, head bbb, review passed");
  expect(await attempts.get("ws-1")).toBeUndefined();
  expect(await attempts.get("ws-2")).toBeUndefined();
  expect(await storage.collection("planner-review-threads").get("thread")).toBeUndefined();
  expect(await storage.get("auto-build")).toBeUndefined();
  expect(await storage.get("auto-build-supervisor")).toBeUndefined();
  expect(await supervisor.collection("dispatches").get("ws-1")).toBeUndefined();
  expect(await supervisor.collection("pull-request-notifications").get("ws-1")).toBeUndefined();
});

test("a project without attempts or Auto Build migrates without writing Planner records", async () => {
  const storage = createMemoryStorage();
  const ctx = makeCommandContext({ storage, params: {}, overrides: { activity: createMemoryActivity() } });
  await createTicketCommand.run(ctx, { title: "Fresh" });
  const commit = storage.records.commit;
  let commits = 0;
  storage.records.commit = (input) => {
    commits += 1;
    return commit(input);
  };
  const remove = storage.delete;
  let deletes = 0;
  storage.delete = (key) => {
    deletes += 1;
    return remove(key);
  };

  await migrateAttempts(ctx);
  expect([commits, deletes]).toEqual([0, 0]);
});

const commentsOn = async (ctx: ReturnType<typeof makeCommandContext>, ticketId: string) => {
  const page = await ctx.activity.query({
    resource: { projectId: ctx.projectId, extensionId: ctx.extensionId, type: "ticket", id: ticketId },
  });
  return page.items.filter(({ kind }) => kind === "change");
};

test("publishes one complete summary for a ticket with more attempts than a page", async () => {
  const storage = createMemoryStorage();
  const ctx = makeCommandContext({ storage, params: {}, overrides: { activity: createMemoryActivity() } });
  const ticket = await createTicketCommand.run(ctx, { title: "Busy" });
  const attempts = storage.collection<Record<string, unknown>>("planner-attempts");
  for (let index = 0; index < 150; index += 1)
    await attempts.put(`ws-${index}`, { ticketId: ticket.id, workspaceShorthand: `WS-${index}`, revisions: [] });

  await migrateAttempts(ctx);

  const comments = await commentsOn(ctx, ticket.id);
  expect(comments).toHaveLength(1);
  for (let index = 0; index < 150; index += 1) expect(comments[0]!.body).toContain(`WS-${index} no submitted revision`);
  expect(await attempts.get("ws-149")).toBeUndefined();
});

test("keeps unsummarized attempts when Activity is unavailable and resumes on the next open", async () => {
  const storage = createMemoryStorage();
  const ctx = makeCommandContext({ storage, params: {}, overrides: { activity: createMemoryActivity() } });
  const failing = await createTicketCommand.run(ctx, { title: "Failing" });
  const healthy = await createTicketCommand.run(ctx, { title: "Healthy" });
  const publish = ctx.activity.publish;
  let available = false;
  ctx.activity.publish = (resource, entry) => {
    if (resource.id === failing.id && !available) throw new Error("Activity is unavailable.");
    return publish(resource, entry);
  };
  const attempts = storage.collection<Record<string, unknown>>("planner-attempts");
  await attempts.put("ws-1", { ticketId: failing.id, workspaceShorthand: "WS-1", revisions: [] });
  await attempts.put("ws-2", { ticketId: healthy.id, workspaceShorthand: "WS-2", revisions: [] });

  await expect(migrateAttempts(ctx)).rejects.toThrow("Activity is unavailable.");
  expect(await attempts.get("ws-1")).toBeDefined();
  expect(await attempts.get("ws-2")).toBeDefined();

  available = true;
  await migrateAttempts(ctx);

  expect((await commentsOn(ctx, failing.id))[0]!.body).toContain("WS-1 no submitted revision");
  expect(await commentsOn(ctx, healthy.id)).toHaveLength(1);
  expect(await attempts.get("ws-1")).toBeUndefined();
});

test("resumes a migration interrupted while deleting a ticket's attempts without changing its summary", async () => {
  const storage = createMemoryStorage();
  const ctx = makeCommandContext({ storage, params: {}, overrides: { activity: createMemoryActivity() } });
  const ticket = await createTicketCommand.run(ctx, { title: "Interrupted" });
  const attempts = storage.collection<Record<string, unknown>>("planner-attempts");
  for (let index = 0; index < 150; index += 1)
    await attempts.put(`ws-${index}`, { ticketId: ticket.id, workspaceShorthand: `WS-${index}`, revisions: [] });
  const commit = storage.records.commitIfCurrent;
  let deletes = 0;
  storage.records.commitIfCurrent = (group) => {
    if (group.edits.every((edit) => edit.deleted) && ++deletes === 2) throw new Error("Interrupted");
    return commit(group);
  };

  await expect(migrateAttempts(ctx)).rejects.toThrow("Interrupted");
  await migrateAttempts(ctx);

  const comments = await commentsOn(ctx, ticket.id);
  expect(comments).toHaveLength(1);
  expect(comments[0]!.body).toContain("WS-149 no submitted revision");
  expect(await attempts.get("ws-149")).toBeUndefined();
});

test("resumes after an interrupted delete when two tickets' attempts interleave", async () => {
  const storage = createMemoryStorage();
  const ctx = makeCommandContext({ storage, params: {}, overrides: { activity: createMemoryActivity() } });
  const first = await createTicketCommand.run(ctx, { title: "First" });
  const second = await createTicketCommand.run(ctx, { title: "Second" });
  const attempts = storage.collection<Record<string, unknown>>("planner-attempts");
  for (let index = 0; index < 150; index += 1) {
    const id = String(index).padStart(4, "0");
    await attempts.put(`ws-${id}-a`, { ticketId: first.id, workspaceShorthand: `A-${index}`, revisions: [] });
    await attempts.put(`ws-${id}-b`, { ticketId: second.id, workspaceShorthand: `B-${index}`, revisions: [] });
  }
  const commit = storage.records.commitIfCurrent;
  let deletes = 0;
  storage.records.commitIfCurrent = (group) => {
    if (group.edits.every((edit) => edit.deleted) && ++deletes === 2) throw new Error("Interrupted");
    return commit(group);
  };

  await expect(migrateAttempts(ctx)).rejects.toThrow("Interrupted");
  await migrateAttempts(ctx);

  for (const [ticket, prefix] of [
    [first, "A"],
    [second, "B"],
  ] as const) {
    const comments = await commentsOn(ctx, ticket.id);
    expect(comments).toHaveLength(1);
    expect(comments[0]!.body).toContain(`${prefix}-149 no submitted revision`);
  }
  expect(await attempts.get("ws-0149-a")).toBeUndefined();
});

test("finishes when an attempt syncs in after its ticket's summary was published", async () => {
  const storage = createMemoryStorage();
  const ctx = makeCommandContext({ storage, params: {}, overrides: { activity: createMemoryActivity() } });
  const first = await createTicketCommand.run(ctx, { title: "First" });
  const second = await createTicketCommand.run(ctx, { title: "Second" });
  const attempts = storage.collection<Record<string, unknown>>("planner-attempts");
  const [early, late] = [first.id, second.id].sort();
  await attempts.put("ws-1", { ticketId: early, workspaceShorthand: "WS-1", revisions: [] });
  await attempts.put("ws-2", { ticketId: late, workspaceShorthand: "WS-2", revisions: [] });
  const publish = ctx.activity.publish;
  let available = false;
  ctx.activity.publish = (resource, entry) => {
    if (resource.id === late && !available) throw new Error("Activity is unavailable.");
    return publish(resource, entry);
  };
  await expect(migrateAttempts(ctx)).rejects.toThrow("Activity is unavailable.");

  await attempts.put("ws-3", { ticketId: early, workspaceShorthand: "WS-3", revisions: [] });
  available = true;
  await migrateAttempts(ctx);

  const summaries = (await commentsOn(ctx, early!)).map(({ body }) => body);
  expect(summaries.join("\n")).toContain("WS-1");
  expect(summaries.join("\n")).toContain("WS-3");
  expect(await attempts.get("ws-3")).toBeUndefined();
});

test("summarizes attempts synced in just before deletion and keeps a newer unreviewed revision unreviewed", async () => {
  const storage = createMemoryStorage();
  const ctx = makeCommandContext({ storage, params: {}, overrides: { activity: createMemoryActivity() } });
  const ticket = await createTicketCommand.run(ctx, { title: "Late sync" });
  const attempts = storage.collection<Record<string, unknown>>("planner-attempts");
  await attempts.put("ws-1", {
    ticketId: ticket.id,
    workspaceShorthand: "WS-1",
    revisions: [{ revision: 1, headSha: "first-head", reviews: [{ verdict: "passed" }] }],
  });
  const syncLateAttempt = async () => {
    await attempts.put("ws-2", {
      ticketId: ticket.id,
      workspaceShorthand: "WS-2",
      revisions: [
        { revision: 1, headSha: "old-head", reviews: [{ verdict: "passed" }] },
        {
          revision: 2,
          headSha: "new-head",
          reviews: [
            { verdict: "passed", state: "dismissed", reviewedHeadSha: "new-head" },
            { verdict: "passed", state: "submitted", reviewedHeadSha: "wrong-head" },
          ],
        },
      ],
    });
  };
  let synced = false;
  const { commit, commitIfCurrent } = storage.records;
  const injectSync = async (group: Parameters<typeof commit>[0]) => {
    if (!synced && group.edits.some(({ recordId, deleted }) => deleted && recordId.includes("planner-attempts"))) {
      synced = true;
      await syncLateAttempt();
    }
  };
  storage.records.commit = async (group) => {
    await injectSync(group);
    return commit(group);
  };
  storage.records.commitIfCurrent = async (group) => {
    await injectSync(group);
    return commitIfCurrent(group);
  };

  await migrateAttempts(ctx);

  expect(synced).toBe(true);
  expect((await commentsOn(ctx, ticket.id)).map(({ body }) => body).join("\n")).toContain(
    "WS-2 revision 2, base unknown, head new-head, review none",
  );
  expect(await attempts.get("ws-2")).toBeUndefined();
});

test("waits for a synced ticket's number before removing its attempt history", async () => {
  const storage = createMemoryStorage();
  const ctx = makeCommandContext({ storage, params: {}, overrides: { activity: createMemoryActivity() } });
  const ticket = await createTicketCommand.run(ctx, { title: "Syncing" });
  const original = ctx.resources.identity;
  ctx.resources.identity = async () => null;
  const attempts = storage.collection<Record<string, unknown>>("planner-attempts");
  await attempts.put("ws-1", { ticketId: ticket.id, workspaceShorthand: "WS-1", revisions: [] });
  await migrateAttempts(ctx);
  expect(await attempts.get("ws-1")).toBeDefined();
  ctx.resources.identity = original;
  await migrateAttempts(ctx);
  expect((await commentsOn(ctx, ticket.id))[0]?.body).toContain("WS-1 no submitted revision");
  expect(await attempts.get("ws-1")).toBeUndefined();
});

test("reconciles an attempt synced after the initial migration and waits for its ticket record", async () => {
  const storage = createMemoryStorage();
  const ctx = makeCommandContext({ storage, params: {}, overrides: { activity: createMemoryActivity() } });
  const ticket = await createTicketCommand.run(ctx, { title: "Still syncing" });
  const owningTicket = (await ticketRecords(storage).get(ticket.id))!;
  await migrateAttempts(ctx);

  const attempts = storage.collection<Record<string, unknown>>("planner-attempts");
  const lateId = "a-late-ticket";
  await attempts.put("ws-1", { ticketId: lateId, workspaceShorthand: "WS-1", revisions: [] });
  await attempts.put("ws-2", { ticketId: ticket.id, workspaceShorthand: "WS-2", revisions: [] });
  await migrateAttempts(ctx);

  expect(await attempts.get("ws-1")).toBeDefined();
  expect(await attempts.get("ws-2")).toBeUndefined();
  expect(await commentsOn(ctx, ticket.id)).toHaveLength(1);

  await ticketRecords(storage).put(lateId, { ...owningTicket, id: lateId });
  const original = ctx.resources.identity;
  ctx.resources.identity = (input) => original({ ...input, id: ticket.id });
  await migrateAttempts(ctx);
  expect((await commentsOn(ctx, lateId))[0]?.body).toContain("WS-1 no submitted revision");
  expect(await attempts.get("ws-1")).toBeUndefined();
});
