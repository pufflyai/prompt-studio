import { expect, test } from "bun:test";
import { putAttempt } from "../data/attempt-storage";
import { listAttempts } from "../data/attempt-storage.fixture";
import { tagsCollection } from "../data/collections";
import { seedDefaultTags } from "../data/seed";
import { putTicket, ticketsCollection } from "../data/ticket-context.fixture";
import { fixture } from "./auto-build.fixture";
import { waitingPage } from "./auto-build-candidate-pages.fixture";
import { autoBuildDispatchCommand } from "./auto-build-dispatch";
import { configureAutoBuildCommand } from "./auto-build-mode";
import { nextTicketsCommand } from "./next-tickets";
import { runAttemptCommand } from "./run-attempt";
import { sessionQuery } from "./session-query.fixture";
import { sessionRecord } from "./session-record.fixture";

async function trackFixture() {
  const result = await fixture(6);
  await seedDefaultTags(result.storage);
  await tagsCollection(result.storage).put("track", {
    id: "track",
    name: "Track",
    type: "single_select",
    sortOrder: 3,
    options: [
      { id: "workbench", name: "Workbench", sortOrder: 0, color: "gray", icon: null, description: null },
      { id: "planner", name: "Planner", sortOrder: 1, color: "green", icon: null, description: null },
    ],
  });
  const ticket = async (title: string, track = "workbench", dependsOn: string[] = []) => {
    const created = await result.ticket(title, dependsOn);
    const stored = (await ticketsCollection(result.storage).get(created.id))!;
    return putTicket(result.storage, { ...stored, tags: { track } });
  };
  return { ...result, ticket };
}

async function submitDependency(result: Awaited<ReturnType<typeof trackFixture>>) {
  const parent = await result.ticket("Panel rules");
  const started = await runAttemptCommand.run(result.ctx, { ticket: parent.id });
  const attempt = await putAttempt(result.storage, {
    ...started.attempt,
    revisions: [
      {
        revision: 1,
        baseSha: "main-sha",
        headSha: "panel-rules-head",
        changeRequestReportId: "report",
        submittedAt: new Date().toISOString(),
        submittedBy: { type: "agent", id: "agent", displayName: "Agent" },
        reviews: [],
      },
    ],
  });
  result.ctx.sessions.get = async () =>
    sessionRecord({
      id: started.session.id,
      title: "Finished",
      status: "completed",
    });
  return { parent, attempt };
}

test.each([
  "deleted folder",
  "missing metadata",
])("a historical workspace with %s does not prevent discovery or dispatch of another ticket", async (scenario) => {
  const result = await trackFixture();
  const old = await result.ticket("Historical work");
  const started = await runAttemptCommand.run(result.ctx, { ticket: old.id });
  const ready = await result.ticket("Available work");
  const owner = { ...started.session, status: "completed" as const } as never;
  result.ctx.sessions.get = async () => owner;
  result.ctx.sessions.query = sessionQuery(
    async () => [],
    async () => {
      if (scenario === "missing metadata") throw new Error("Workspace not found");
      return [owner];
    },
  );
  result.ctx.workspaces.get = async () =>
    (scenario === "missing metadata"
      ? null
      : {
          id: started.workspace.id,
          root_path: "/deleted-workspace",
          execution_kind: "local",
          provider_capabilities_json: { diff: true },
        }) as never;
  const run = result.ctx.process.run;
  result.ctx.process.run = async (input) =>
    input.command.includes("/deleted-workspace")
      ? { exitCode: 128, stdout: "", stderr: "fatal: cannot change to deleted workspace" }
      : run(input);

  const next = await nextTicketsCommand.run(result.ctx, { tags: ["Workbench"] });
  expect(next.tickets).toContainEqual(expect.objectContaining({ id: ready.id, action: "start" }));
  expect(next.tickets).toContainEqual(
    expect.objectContaining({ id: old.id, action: "recover-workspace", workspaceId: started.workspace.id }),
  );
  expect(await autoBuildDispatchCommand.run(result.ctx, { ticket: ready.id, revision: "test" })).toMatchObject({
    decision: "started",
    ticket: ready.shorthand,
  });
});

test("an explicit scan finds launchable work after a waiting page", async () => {
  const { ctx } = await waitingPage();
  const first = await nextTicketsCommand.run(ctx, { limit: 1 });
  expect(first.tickets).toEqual([]);
  expect(first.nextOffset).toBe(100);
  const scanned = await nextTicketsCommand.run(ctx, { limit: 1, scan: true });
  expect(scanned.tickets.map(({ ticket }) => ticket)).toEqual(["T-101"]);
  expect(scanned.waiting).toHaveLength(100);
});

test("next tickets query selects a tag and explains its waiting dependencies", async () => {
  const { ctx, ticket } = await trackFixture();
  const ready = await ticket("Owner layout");
  const waiting = await ticket("Panel controls", "workbench", [ready.id]);
  await ticket("Planner task", "planner");
  const result = await nextTicketsCommand.run(ctx, { tags: ["workbench"] });
  expect(result.tickets.map(({ id }) => id)).toEqual([ready.id]);
  expect(result.waiting).toContainEqual(
    expect.objectContaining({
      id: waiting.id,
      reason: "dependency-not-ready",
      dependencyIds: [ready.shorthand],
    }),
  );
  expect(result.capacity).toEqual({ running: 0, limit: 6 });
});

test("next tickets keeps submitted stacks available across track boundaries until merged dependencies are required", async () => {
  const result = await trackFixture();
  const { parent } = await submitDependency(result);
  await putTicket(result.storage, { ...parent, tags: { track: "planner" } });
  const child = await result.ticket("Panel controls", "workbench", [parent.id]);
  await configureAutoBuildCommand.run(result.ctx, { enabled: false, requireMergedDependencies: false });
  expect(await nextTicketsCommand.run(result.ctx, { tags: ["Workbench"] })).toMatchObject({
    enabled: false,
    tickets: [expect.objectContaining({ id: child.id, action: "start", baseHeadSha: "panel-rules-head" })],
  });
  await configureAutoBuildCommand.run(result.ctx, { enabled: false, requireMergedDependencies: true });
  expect((await nextTicketsCommand.run(result.ctx, { tags: ["Workbench"] })).tickets).toHaveLength(0);
  const settings = await result.ctx.settings.all();
  result.ctx.settings.all = async () => ({ ...settings, "automation.requireMergedDependencies": false });
  expect((await nextTicketsCommand.run(result.ctx, { tags: ["Workbench"] })).tickets).toHaveLength(1);
});

test("next tickets offers a combined base for independent submitted branches", async () => {
  const result = await trackFixture();
  const { parent, attempt } = await submitDependency(result);
  const other = await result.ticket("Editor reuse");
  await putAttempt(result.storage, {
    ...attempt,
    ticketId: other.id,
    ticketShorthand: other.shorthand,
    workspaceId: "other-workspace",
    revisions: attempt.revisions.map((revision) => ({ ...revision, headSha: "editor-head" })),
  });
  const child = await result.ticket("Combined layout", "workbench", [parent.id, other.id]);
  result.ctx.process.run = async ({ command }) => ({
    exitCode: command.includes("--is-ancestor") && command.at(-1) !== command.at(-2) ? 1 : 0,
    stdout: "main-sha\n",
    stderr: "",
  });
  await configureAutoBuildCommand.run(result.ctx, { enabled: false, blockOnReview: false });
  const next = await nextTicketsCommand.run(result.ctx, { tags: ["Workbench"] });
  expect(next.tickets).toContainEqual(
    expect.objectContaining({
      id: child.id,
      action: "start",
      baseHeadSha: "main-sha",
    }),
  );
});

test("a changed dependency head prevents dispatching a stale combined base", async () => {
  const result = await trackFixture();
  const { parent, attempt } = await submitDependency(result);
  const other = await result.ticket("Other dependency");
  await putTicket(result.storage, { ...parent, statusId: "done" });
  await putTicket(result.storage, { ...other, statusId: "done" });
  await putAttempt(result.storage, {
    ...attempt,
    ticketId: other.id,
    ticketShorthand: other.shorthand,
    workspaceId: "other-workspace",
    revisions: attempt.revisions.map((revision) => ({ ...revision, headSha: "other-head" })),
  });
  const child = await result.ticket("Combined child", "workbench", [parent.id, other.id]);
  const mode = await configureAutoBuildCommand.run(result.ctx, { enabled: true, blockOnReview: false });
  const run = result.ctx.process.run;
  let changed = false;
  result.ctx.process.run = async (input) => {
    if (input.command.includes("commit-tree") && !changed) {
      changed = true;
      await putAttempt(result.storage, {
        ...attempt,
        revisions: attempt.revisions.map((revision) => ({ ...revision, headSha: "replacement-head" })),
      });
    }
    return run(input);
  };
  await expect(autoBuildDispatchCommand.run(result.ctx, { ticket: child.id, revision: mode.revision })).rejects.toThrow(
    "Work changed before dispatch",
  );
  expect(changed).toBe(true);
  expect((await listAttempts(result.storage)).filter(({ ticketId }) => ticketId === child.id)).toHaveLength(0);
});

test("next tickets respects eligibility, draft state and live assignments", async () => {
  const { ctx, storage, ticket } = await trackFixture();
  const ignored = await ticket("Ignored");
  await putTicket(storage, { ...ignored, statusId: "backlog" });
  const draft = await ticket("Draft");
  await putTicket(storage, { ...draft, draft: true });
  const assigned = await ticket("Working");
  ctx.sessions.query = sessionQuery(async () => [
    {
      id: "manual",
      title: "Manual",
      status: "in_progress",
      anchors_json: [{ type: "ticket", id: assigned.id }],
    },
  ]);
  const ready = await ticket("Available");
  const next = await nextTicketsCommand.run(ctx, { tags: ["Workbench"] });
  expect(next.tickets.map(({ id }) => id)).toEqual([ready.id]);
  expect(next.waiting.map(({ id }) => id)).toEqual([assigned.id]);
});

test("next tickets rejects an unknown tag rather than querying the whole project", async () => {
  const { ctx, ticket } = await trackFixture();
  await ticket("Ready");
  await expect(nextTicketsCommand.run(ctx, { tags: ["Unknown"] })).rejects.toThrow("Unknown tag");
});

test("next tickets combines status, tag and direct parent filters", async () => {
  const { ctx, storage, ticket } = await trackFixture();
  const parent = await ticket("Parent");
  const child = await ticket("Child");
  await putTicket(storage, {
    ...child,
    parentId: parent.id,
    tags: { track: "workbench", "default-priority": "default-priority-high" },
  });
  await ticket("Other child");
  expect(
    (
      await nextTicketsCommand.run(ctx, {
        status: "Todo",
        tags: ["Workbench", "High"],
        parent: parent.shorthand,
      })
    ).tickets.map(({ id }) => id),
  ).toEqual([child.id]);
});

test("next tickets explains capacity waits without launching work", async () => {
  const { ctx, storage, ticket } = await trackFixture();
  const ready = await ticket("Ready");
  await ctx.settings.set("automation.maxInProgress", 0);
  const next = await nextTicketsCommand.run(ctx, { tags: ["Workbench"] });
  expect(next.tickets).toHaveLength(0);
  expect(next.waiting).toContainEqual(expect.objectContaining({ id: ready.id, reason: "capacity-full" }));
  expect(await storage.get<{ sessionId: string }>("auto-build-supervisor")).toEqual({
    sessionId: "fixture-supervisor",
  });
});

test("next tickets can explain waits without resolving a Git base when nothing can launch", async () => {
  const { ctx, ticket } = await trackFixture();
  await ticket("Ready");
  await ctx.settings.set("automation.maxInProgress", 0);
  ctx.process.run = async () => {
    throw new Error("No Git repository");
  };
  expect((await nextTicketsCommand.run(ctx, { tags: ["Workbench"] })).waiting).toMatchObject([
    { reason: "capacity-full" },
  ]);
});

test("wake checks, next queries and dispatch share the supervisor scope", async () => {
  const { ctx, storage, ticket } = await trackFixture();
  const workbench = await ticket("Requested work");
  const planner = await ticket("Work outside the prompt", "planner");
  await storage.set("auto-build-supervisor", {
    sessionId: "fixture-supervisor",
    scope: { revision: "test", queries: [{ tags: ["Workbench"] }] },
  });
  expect((await nextTicketsCommand.run(ctx, {})).tickets.map(({ id }) => id)).toEqual([workbench.id]);
  expect((await nextTicketsCommand.run(ctx, { tags: ["Planner"] })).tickets).toEqual([]);
  expect(await autoBuildDispatchCommand.run(ctx, { ticket: planner.id, revision: "test" })).toMatchObject({
    decision: "wait",
    reason: "ticket-not-ready",
  });
});

test("supervisor scopes combine tag filters and expire when the prompt is reconfigured", async () => {
  const { ctx, storage, ticket } = await trackFixture();
  const workbench = await ticket("Workbench work");
  const planner = await ticket("Planner work", "planner");
  await storage.set("auto-build-supervisor", {
    sessionId: "fixture-supervisor",
    scope: { revision: "test", queries: [{ tags: ["Workbench"] }, { tags: ["Planner"] }] },
  });
  expect((await nextTicketsCommand.run(ctx, {})).tickets.map(({ id }) => id)).toEqual([workbench.id, planner.id]);
  await storage.set("auto-build-supervisor", {
    sessionId: "fixture-supervisor",
    scope: { revision: "old-prompt", queries: [{ tags: ["Workbench"] }] },
  });
  expect((await nextTicketsCommand.run(ctx, {})).tickets.map(({ id }) => id)).toEqual([workbench.id, planner.id]);
});

test("a scope change during dispatch prevents launching work outside the new scope", async () => {
  const { ctx, storage, ticket } = await trackFixture();
  const task = await ticket("Requested work");
  await ticket("New scope", "planner");
  await storage.set("auto-build-supervisor", {
    sessionId: "fixture-supervisor",
    scope: { revision: "test", queries: [{ tags: ["Workbench"] }] },
  });
  const run = ctx.process.run;
  let checks = 0;
  ctx.process.run = async (input) => {
    if (input.command.includes("--verify") && ++checks === 2)
      await storage.set("auto-build-supervisor", {
        sessionId: "fixture-supervisor",
        scope: { revision: "test", queries: [{ tags: ["Planner"] }] },
      });
    return run(input);
  };
  await expect(autoBuildDispatchCommand.run(ctx, { ticket: task.id, revision: "test" })).rejects.toThrow(
    "Work scope changed",
  );
  expect(await listAttempts(storage)).toHaveLength(0);
});

test("dependency-only blocker text cannot override current dependency readiness", async () => {
  const { ctx, storage, ticket } = await trackFixture();
  const parent = await ticket("Prerequisite");
  const child = await ticket("Dependent contract", "workbench", [parent.id]);
  await putTicket(storage, {
    ...child,
    blockedReason: `Complete ${parent.shorthand} before implementing this dependent contract.`,
  });
  expect((await nextTicketsCommand.run(ctx, {})).waiting).toContainEqual(
    expect.objectContaining({ id: child.id, reason: "dependency-not-ready" }),
  );
  await putTicket(storage, { ...parent, statusId: "done" });
  expect((await nextTicketsCommand.run(ctx, {})).tickets.map(({ id }) => id)).toContain(child.id);
  expect((await ctx.storage.collection("tickets").get(child.id)) as object).toMatchObject({ dependsOn: [parent.id] });
});
