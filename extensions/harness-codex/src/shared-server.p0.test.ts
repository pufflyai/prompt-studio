import { afterEach, expect, test } from "bun:test";
import { peer, sink } from "./shared-server-peer";

const peers: ReturnType<typeof peer>[] = [];
afterEach(async () => {
  for (const p of peers.splice(0)) await p.runtime.dispose();
});
const setup = () => {
  const p = peer();
  peers.push(p);
  return p;
};
const input = (id: string, project?: string) => ({
  prompt: id,
  cwd: `/tmp/${id}`,
  events: sink(),
  env: { PSTDIO_SESSION_ID: id, ...(project ? { PSTDIO_PROJECT_ID: project } : {}) },
});
test("concurrent owners share one process and route only their thread events", async () => {
  const { runtime, children, calls } = setup();
  const a = input("a", "p");
  const b = input("b", "q");
  const [first, second] = await Promise.all([runtime.run(a), runtime.run(b)]);
  expect(children).toHaveLength(1);
  expect(first.pid).toBe(second.pid);
  children[0].emit({
    method: "item/completed",
    params: {
      threadId: second.agentSessionId,
      turnId: "turn-2",
      item: { id: "b-answer", type: "agentMessage", text: "Only B" },
    },
  });
  children[0].emit({
    method: "item/completed",
    params: { item: { id: "global", type: "agentMessage", text: "No owner" } },
  });
  await first.stop();
  expect(await first.done).toEqual({ status: "cancelled" });
  children[0].emit({
    method: "turn/completed",
    params: { threadId: second.agentSessionId, turn: { id: "turn-2", status: "completed" } },
  });
  expect(await second.done).toEqual({ status: "completed" });
  expect(JSON.stringify(a.events.getMessages())).not.toContain("Only B");
  expect(JSON.stringify(b.events.getMessages())).toContain("Only B");
  expect(JSON.stringify(b.events.getMessages())).not.toContain("No owner");
  expect(calls.filter((c) => c.method === "initialize")).toHaveLength(1);
});
test("thread config owns attribution and host-only sessions omit project identity", async () => {
  const { runtime, calls, spawns } = setup();
  await runtime.run(input("a", "p"));
  await runtime.run(input("host"));
  expect(spawns).toHaveLength(1);
  expect(spawns[0]?.env?.PSTDIO_SESSION_ID).toBeUndefined();
  expect(spawns[0]?.env?.PSTDIO_PROJECT_ID).toBeUndefined();
  const starts = calls.filter((c) => c.method === "thread/start");
  expect(starts[0].params).toMatchObject({
    cwd: "/tmp/a",
    config: { "shell_environment_policy.set": { PSTDIO_SESSION_ID: "a", PSTDIO_PROJECT_ID: "p" } },
  });
  expect(starts[1].params).toMatchObject({
    cwd: "/tmp/host",
    config: {
      "shell_environment_policy.set": { PSTDIO_SESSION_ID: "host", PSTDIO_PROJECT_ID: "", USER_VALUE: "kept" },
    },
  });
});
test("retiring one project interrupts only its turn and history readers reuse the server", async () => {
  const { runtime, children, calls } = setup();
  const a = await runtime.run(input("a", "p"));
  const b = await runtime.run(input("b", "q"));
  await runtime.disposeScope("p");
  expect(await a.done).toEqual({ status: "cancelled" });
  expect(children).toHaveLength(1);
  expect(calls.filter((c) => c.method === "turn/interrupt").map((c) => c.params.threadId)).toEqual([a.agentSessionId]);
  await runtime.readMessages({ agentSessionId: "old", env: { PSTDIO_PROJECT_ID: "q" } });
  expect(children).toHaveLength(1);
  await b.stop();
  expect(await b.done).toEqual({ status: "cancelled" });
});
test("loaded native threads cannot be reassigned to another host identity", async () => {
  const { runtime, calls } = setup();
  const a = await runtime.run(input("a", "p"));
  await a.stop();
  await expect(runtime.run({ ...input("b", "q"), agentSessionId: a.agentSessionId })).rejects.toThrow(
    "different host session",
  );
  expect(calls.filter((c) => c.method === "turn/start")).toHaveLength(1);
});
test("cwd changes keep the same owner and different Codex homes remain separate", async () => {
  const { runtime, children, calls } = setup();
  const a = input("a", "p");
  const first = await runtime.run(a);
  await first.stop();
  await first.done;
  await runtime.run({ ...a, cwd: "/tmp/changed", agentSessionId: first.agentSessionId });
  expect(children).toHaveLength(1);
  expect(calls.filter((c) => c.method === "thread/start")).toHaveLength(1);
  await runtime.run({ ...input("b", "p"), env: { ...input("b", "p").env, CODEX_HOME: "/tmp/other-home" } });
  expect(children).toHaveLength(2);
});

test.each([
  "thread/start",
  "turn/start",
])("cancellation during %s waits for ownership and leaves another thread alive", async (method) => {
  const { runtime, children, calls, holdNext } = setup();
  const signal = new AbortController();
  const held = holdNext(method);
  const pending = runtime.run({ ...input("a", "p"), signal: signal.signal });
  const result = pending.catch((error) => error);
  await held.requested;
  signal.abort();
  const b = await runtime.run(input("b", "q"));
  held.reply();
  const a = await result;
  if (method === "thread/start") {
    expect(a).toBeInstanceOf(Error);
    expect(calls.filter((c) => c.method === "turn/start")).toHaveLength(1);
  } else {
    expect(await a.done).toEqual({ status: "cancelled" });
  }
  expect(children).toHaveLength(1);
  await b.stop();
  expect(await b.done).toEqual({ status: "cancelled" });
});
test("shared process loss disconnects every active owner and reconciles without replay", async () => {
  const { runtime, children, calls } = setup();
  const a = input("a", "p");
  const b = input("b", "q");
  const first = await runtime.run(a);
  const second = await runtime.run(b);
  children[0].kill();
  expect(await first.done).toEqual({ status: "disconnected" });
  expect(await second.done).toEqual({ status: "disconnected" });
  const recovered = await runtime.run({ ...a, agentSessionId: first.agentSessionId });
  expect(children).toHaveLength(2);
  expect(calls.filter((c) => c.method === "turn/start")).toHaveLength(3);
  expect(calls.filter((c) => c.method === "thread/read").map((c) => c.params.threadId)).toContain(first.agentSessionId);
  await recovered.stop();
  await recovered.done;
});

test("a turn rejected by a stale Codex login restarts the shared server for the next turn", async () => {
  const { runtime, children, calls, holdNext } = setup();
  const a = input("a", "p");
  const held = holdNext("turn/start");
  const pending = runtime.run(a);
  await held.requested;
  // The rejection can arrive before the turn/start reply.
  children[0].emit({
    method: "turn/completed",
    params: {
      threadId: "thread-1",
      turn: {
        id: "turn-1",
        status: "failed",
        error: { message: "Please sign in again.", codexErrorInfo: "unauthorized" },
      },
    },
  });
  held.reply();
  const first = await pending;
  expect(await first.done).toEqual({ status: "failed" });
  expect(JSON.stringify(a.events.getMessages())).toContain("Please sign in again.");
  const resumed = await runtime.run({ ...a, agentSessionId: first.agentSessionId });
  expect(children).toHaveLength(2);
  expect(calls.filter((c) => c.method === "thread/resume").map((c) => c.params.threadId)).toEqual([
    first.agentSessionId,
  ]);
  await resumed.stop();
  await resumed.done;
});

test("aborting a delayed goal update keeps other owners connected", async () => {
  const { runtime, children, holdNext, calls } = setup();
  const a = input("a", "p");
  const first = await runtime.run(a);
  const second = await runtime.run(input("b", "q"));
  const held = holdNext("thread/goal/set");
  const controller = new AbortController();
  const updated = runtime.prepareGoalUpdate(a)!({ objective: "goal" }, controller.signal).catch((error) => error);
  await held.requested;
  controller.abort();
  held.reply();
  expect(await updated).toBeInstanceOf(Error);
  expect(await first.done).toEqual({ status: "cancelled" });
  expect(children).toHaveLength(1);
  expect(calls.filter((c) => c.method === "thread/goal/set" && c.params.objective)).toHaveLength(1);
  await second.stop();
  expect(await second.done).toEqual({ status: "cancelled" });
});
test("lost thread creation never dispatches autonomous work and read failures never retry", async () => {
  const { runtime, children, holdNext, calls } = setup();
  const held = holdNext("thread/start");
  const pending = runtime.run(input("a")).catch((error) => error);
  await held.requested;
  children[0].kill();
  expect(await pending).toBeInstanceOf(Error);
  expect(calls.filter((c) => c.method === "turn/start" || c.method === "thread/goal/set")).toHaveLength(0);
  const read = holdNext("thread/read");
  const reading = runtime.readMessages({ agentSessionId: "old" }).catch((error) => error);
  await read.requested;
  children[1].kill();
  expect(await reading).toBeInstanceOf(Error);
  expect(calls.filter((c) => c.method === "thread/read")).toHaveLength(1);
});

test("shell allowlists preserve user entries and include host attribution", async () => {
  const { runtime, calls } = setup();
  await runtime.run(input("a", "p"));
  const config = calls.find((call) => call.method === "thread/start")!.params.config as Record<string, unknown>;
  expect(config["shell_environment_policy.include_only"]).toEqual([
    "PATH",
    "HOME",
    "USER_VALUE",
    "PSTDIO_SESSION_ID",
    "PSTDIO_PROJECT_ID",
    "PSTDIO_INVOCATION_TOKEN",
  ]);
});

test("request credentials stay in their thread and rotate on resume", async () => {
  const { runtime, calls, spawns } = setup();
  const first = await runtime.run({
    ...input("credential-a", "project"),
    env: {
      PSTDIO_SESSION_ID: "credential-a",
      PSTDIO_PROJECT_ID: "project",
      PSTDIO_INVOCATION_TOKEN: "first-token",
    },
  });
  await first.stop();
  await runtime.run({
    ...input("credential-a", "project"),
    agentSessionId: first.agentSessionId!,
    env: {
      PSTDIO_SESSION_ID: "credential-a",
      PSTDIO_PROJECT_ID: "project",
      PSTDIO_INVOCATION_TOKEN: "next-token",
    },
  });
  await runtime.run(input("credential-b", "project"));
  expect(spawns[0]?.env?.PSTDIO_INVOCATION_TOKEN).toBeUndefined();
  const threads = calls.filter((c) => c.method === "thread/start" || c.method === "thread/resume");
  expect(
    threads.map(
      (call) =>
        (call.params.config as Record<string, Record<string, string>>)["shell_environment_policy.set"]
          .PSTDIO_INVOCATION_TOKEN,
    ),
  ).toEqual(["first-token", "next-token", ""]);
});

test("credential rotation waits for native unload before cold resuming", async () => {
  const p = setup();
  const firstInput = {
    ...input("credential-owner", "project"),
    env: {
      PSTDIO_SESSION_ID: "credential-owner",
      PSTDIO_PROJECT_ID: "project",
      PSTDIO_INVOCATION_TOKEN: "synthetic-a",
    },
  };
  const first = await p.runtime.run(firstInput);
  await first.stop();
  const held = p.holdNext("thread/unsubscribe");
  const replacing = p.runtime.run({
    ...firstInput,
    agentSessionId: first.agentSessionId!,
    env: { ...firstInput.env, PSTDIO_INVOCATION_TOKEN: "synthetic-b" },
  });
  await held.requested;
  held.reply({ status: "unsubscribed" });
  await Bun.sleep(0);
  expect(p.calls.filter((call) => call.method === "thread/resume")).toHaveLength(0);
  expect(p.calls.filter((call) => call.method === "turn/start")).toHaveLength(1);
  p.children[0].emit({ method: "thread/closed", params: { threadId: first.agentSessionId } });
  const next = await replacing;
  expect(next.agentSessionId).toBe(first.agentSessionId);
  expect(p.children).toHaveLength(1);
  expect(p.calls.filter((call) => call.method === "thread/resume")).toHaveLength(1);
  await next.stop();
});

test("unconfirmed detachment cannot admit a replacement credential", async () => {
  const p = setup();
  const a = {
    ...input("unconfirmed-owner", "project"),
    env: {
      PSTDIO_SESSION_ID: "unconfirmed-owner",
      PSTDIO_PROJECT_ID: "project",
      PSTDIO_INVOCATION_TOKEN: "synthetic-a",
    },
  };
  const first = await p.runtime.run(a);
  await first.stop();
  const held = p.holdNext("thread/unsubscribe");
  const replacing = p.runtime
    .run({ ...a, agentSessionId: first.agentSessionId!, env: { ...a.env, PSTDIO_INVOCATION_TOKEN: "synthetic-b" } })
    .catch((error) => error);
  await held.requested;
  held.reply({ status: "notSubscribed" });
  expect(await replacing).toBeInstanceOf(Error);
  const retry = p.holdNext("thread/unsubscribe");
  const same = p.runtime.run({ ...a, agentSessionId: first.agentSessionId! }).catch((error) => error);
  const outcome = await Promise.race([retry.requested.then(() => "unload"), same.then(() => "dispatched")]);
  expect(outcome).toBe("unload");
  retry.reply({ status: "notSubscribed" });
  expect(await same).toBeInstanceOf(Error);
  expect(p.calls.filter((call) => call.method === "thread/resume")).toHaveLength(0);
  expect(p.calls.filter((call) => call.method === "turn/start")).toHaveLength(1);
});

test("credential rotation preserves autonomous work and rejects a changing goal snapshot", async () => {
  const p = setup();
  const a = {
    ...input("goal-owner", "project"),
    env: { PSTDIO_SESSION_ID: "goal-owner", PSTDIO_PROJECT_ID: "project", PSTDIO_INVOCATION_TOKEN: "synthetic-a" },
  };
  const worker = p.runtime.worker(a);
  const id = await worker.load(a);
  const held = p.holdNext("thread/goal/get");
  const loading = worker
    .load({ ...a, agentSessionId: id, env: { ...a.env, PSTDIO_INVOCATION_TOKEN: "synthetic-b" } }, true)
    .catch((error) => error);
  await held.requested;
  p.children[0].emit({ method: "thread/goal/updated", params: { threadId: id, goal: { status: "active" } } });
  held.reply({ goal: null });
  expect(await loading).toBeInstanceOf(Error);
  expect(
    p.calls.some((call) => ["thread/unsubscribe", "thread/goal/set", "turn/interrupt"].includes(call.method)),
  ).toBe(false);
});

test("an exclusive goal clears the preceding request's shell identity", async () => {
  const p = setup();
  const a = input("goal", "project");
  const first = await p.runtime.run({ ...a, env: { ...a.env, PSTDIO_INVOCATION_TOKEN: "synthetic" } });
  await first.stop();
  await p.runtime.run(
    { ...a, agentSessionId: first.agentSessionId! },
    { method: "thread/goal/set", params: { status: "active", objective: "work" }, goal: true },
  );
  const resume = p.calls.find((call) => call.method === "thread/resume");
  expect(resume?.params.config).toMatchObject({ "shell_environment_policy.set": { PSTDIO_INVOCATION_TOKEN: "" } });
});

test("cancelled goal inspection cannot unload a thread", async () => {
  const p = setup();
  const a = input("cancel", "project");
  const worker = p.runtime.worker(a);
  const id = await worker.load(a);
  const held = p.holdNext("thread/goal/get");
  const controller = new AbortController();
  const result = worker
    .load(
      { ...a, agentSessionId: id, signal: controller.signal, env: { ...a.env, PSTDIO_INVOCATION_TOKEN: "synthetic" } },
      true,
    )
    .catch((error) => error);
  await held.requested;
  controller.abort();
  held.reply({ goal: null });
  expect(await result).toBeInstanceOf(Error);
  expect(p.calls.some((call) => call.method === "thread/unsubscribe")).toBe(false);
});

test("a session cannot be released for reuse without confirming unload on a shared server", async () => {
  const p = setup();
  const first = await p.runtime.run(input("a", "project"));
  await first.stop();
  await p.runtime.run(input("b", "project"));
  const held = p.holdNext("thread/unsubscribe");
  const result = p.runtime.releaseSession("project", "a").catch((error) => error);
  await held.requested;
  held.reply({ status: "notSubscribed" });
  expect(await result).toBeInstanceOf(Error);
});

test("a copied thread waits for unload before becoming available for resume", async () => {
  const p = setup();
  const a = input("source", "project");
  const first = await p.runtime.run(a);
  const held = p.holdNext("thread/unsubscribe");
  const copied = p.runtime.fork({ ...a, agentSessionId: first.agentSessionId! });
  await held.requested;
  held.reply({ status: "unsubscribed" });
  expect(await Promise.race([copied, Bun.sleep(0).then(() => "pending")])).toBe("pending");
  p.children[0].emit({ method: "thread/closed", params: { threadId: "forked-thread" } });
  expect(await copied).toBe("forked-thread");
});

test("control reload after cancelled rotation does not restore the first request's identity", async () => {
  const p = setup();
  const a = input("reload", "project");
  const initial = { ...a, env: { ...a.env, PSTDIO_INVOCATION_TOKEN: "synthetic" } };
  const worker = p.runtime.worker(initial);
  const threadId = await worker.load(initial);
  let changes = 0;
  const stop = p.runtime.observeCommands({ ...a, agentSessionId: threadId }, () => changes++);
  const held = p.holdNext("thread/unsubscribe");
  const controller = new AbortController();
  const rotation = worker
    .load({ ...a, agentSessionId: threadId, signal: controller.signal }, true)
    .catch((error) => error);
  await held.requested;
  controller.abort();
  held.reply({ status: "unsubscribed" });
  p.children[0].emit({ method: "thread/closed", params: { threadId } });
  expect(await rotation).toBeInstanceOf(Error);
  expect(changes).toBeGreaterThan(0);
  stop();
  await worker.request("thread/goal/clear", { threadId });
  expect(p.calls.find((call) => call.method === "thread/resume")?.params.config).toMatchObject({
    "shell_environment_policy.set": { PSTDIO_INVOCATION_TOKEN: "" },
  });
});

test("a cancelled first start retries with a new thread when no rollout was saved", async () => {
  const p = setup();
  const a = input("retry", "project");
  const controller = new AbortController();
  const held = p.holdNext("thread/start");
  const attempt = p.runtime
    .run({ ...a, signal: controller.signal, env: { ...a.env, PSTDIO_INVOCATION_TOKEN: "first" } })
    .catch((error) => error);
  await held.requested;
  controller.abort();
  held.reply();
  expect(await attempt).toBeInstanceOf(Error);
  const retry = await p.runtime.run({ ...a, env: { ...a.env, PSTDIO_INVOCATION_TOKEN: "second" } });
  expect(p.calls.filter((call) => call.method === "thread/start")).toHaveLength(2);
  expect(p.calls.some((call) => call.method === "thread/resume")).toBe(false);
  await retry.stop();
});

test("list saved threads only from the requested folder and preserve the cursor", async () => {
  const { runtime, calls, holdNext } = setup();
  const request = holdNext("thread/list");
  const pending = runtime.listSessions({ cwd: "/repo", cursor: "before" });
  await request.requested;
  expect(calls.at(-1)?.params).toMatchObject({ cwd: "/repo", cursor: "before" });
  request.reply({
    data: [
      { id: "one", cwd: "/repo", name: "Review", preview: "Hello", updatedAt: 10 },
      { id: "other", cwd: "/unrelated", updatedAt: 11 },
    ],
    nextCursor: "after",
  });
  expect(await pending).toEqual({
    sessions: [{ agentSessionId: "one", title: "Review", updatedAt: "1970-01-01T00:00:10.000Z" }],
    nextCursor: "after",
  });
});

test("an unlisted ID cannot silently attach a thread to another working folder", async () => {
  const { runtime, holdNext } = setup();
  const request = holdNext("thread/read");
  const pending = runtime.readMessages({ agentSessionId: "id", cwd: "/default" });
  await request.requested;
  request.reply({ thread: { cwd: "/branch", turns: [] } });
  await expect(pending).rejects.toThrow("different folder");
});
