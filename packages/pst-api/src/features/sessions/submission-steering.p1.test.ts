import { expect } from "bun:test";
import type {
  HarnessEventSink,
  HarnessExit,
  HarnessSteeringInput,
  HarnessSteeringResult,
  SessionSubmissionReceipt,
} from "pst-api-contracts";
import { type OpenTestApp, testWithApp } from "../../test-utils/test-with-app";
import { createSessionsApi } from "../extensions/command-environment/sessions";
import { createTestHarnessRecord, createTestHarnessRegistry, testHarnessId } from "../harnesses/test-harness-registry";

type Steering = "accept" | "reject" | "reject-after-stop" | "unsupported";

// A harness whose turns keep running until the test finishes them, like an agent in a long tool call.
const fixture = async (open: OpenTestApp, steering: Steering) => {
  const runs: { events: HarnessEventSink; done: { resolve: (exit: HarnessExit) => void } }[] = [];
  const steered: HarnessSteeringInput[] = [];
  const started = Promise.withResolvers<void>();
  // Set once the API exists: resolves after the host has settled the first request.
  let firstSettled = async () => {};
  const add = (events: HarnessEventSink, value: Record<string, unknown>) =>
    events.push({ op: "add", path: `/messages/${events.getMessages().length}`, value });
  const turn = (input: { prompt: string; events: HarnessEventSink }) => {
    const done = Promise.withResolvers<HarnessExit>();
    const run = { events: input.events, done };
    runs.push(run);
    add(input.events, { id: `user-${runs.length}`, role: "user", parts: [{ type: "text", text: input.prompt }] });
    add(input.events, { id: `working-${runs.length}`, role: "assistant", parts: [{ type: "text", text: "Working" }] });
    started.resolve();
    const steer = async (input: HarnessSteeringInput): Promise<HarnessSteeringResult> => {
      steered.push(input);
      if (steering === "reject") return { status: "rejected", reason: "The turn cannot take input now." };
      // The person stops the session while the agent still holds the input; it refuses it afterwards.
      if (steering === "reject-after-stop") {
        await firstSettled();
        return { status: "rejected", reason: "The turn ended before taking the input." };
      }
      add(run.events, { id: input.deliveryId, role: "user", parts: [{ type: "text", text: input.prompt }] });
      return { status: "accepted" };
    };
    return {
      agentSessionId: "native",
      done: done.promise,
      stop: () => done.resolve({ status: "cancelled" }),
      ...(steering === "unsupported" ? {} : { steer }),
    };
  };
  const app = await open({
    harnessRegistry: createTestHarnessRegistry([
      createTestHarnessRecord("live", {
        provider: {
          cwdRequirement: "optional",
          start: async (_ctx, input) => turn(input),
          resume: async (_ctx, input) => turn(input),
        },
      }),
    ]),
  });
  const project = await app.deps.projectService.create({ name: "Live submissions" });
  const workspace = await app.deps.workspaceService.ensureDefault({ project_id: project.id, name: "Default" });
  const api = createSessionsApi(app.deps, {
    projectId: project.id,
    project: { ...project, shorthand: "L" },
    extensionId: "pstdio.test",
  });
  const receiptRow = async (key: string) =>
    (await app.deps.sessionQueueEntriesService.getSubmission({
      project_id: project.id,
      owner_id: "local",
      extension_id: "pstdio.test",
      key,
    })) ?? undefined;
  const first = await api.submissions.submit({
    key: "first",
    target: { kind: "new", title: "Thread", workspaceId: workspace!.id, harness: { harnessId: testHarnessId("live") } },
    prompt: "Run the long task",
  });
  await started.promise;
  await until(async () => (await api.submissions.get({ key: "first" }))?.status === "running");
  firstSettled = () =>
    until(async () => ["cancelled", "finishing_cancelled"].includes((await receiptRow("first"))?.status ?? ""));
  const reply = (key: string, prompt: string) =>
    api.submissions.submit({ key, target: { kind: "existing", sessionId: first.sessionId, steer: true }, prompt });
  /** The agent answers and the run ends. */
  const finish = (index = runs.length - 1) => {
    const run = runs[index]!;
    add(run.events, { id: `final-${index + 1}`, role: "assistant", parts: [{ type: "text", text: "Final answer" }] });
    run.done.resolve({ status: "completed" });
  };
  const receipt = (key: string) => api.submissions.get({ key }) as Promise<SessionSubmissionReceipt>;
  return { app, api, first, reply, finish, receipt, runs, steered };
};

const until = async (condition: () => Promise<boolean> | boolean) => {
  const deadline = Date.now() + 10_000;
  while (!(await condition())) {
    if (Date.now() > deadline) throw new Error("Timed out waiting for the condition.");
    await Bun.sleep(5);
  }
};

testWithApp("conditional steering queues a different audience and joins only the named request", async (open) => {
  const f = await fixture(open, "accept");
  try {
    const send = (key: string, steerIfRequestId: string) =>
      f.api.submissions.submit({
        key,
        prompt: key,
        target: { kind: "existing", sessionId: f.first.sessionId, steerIfRequestId },
      });
    expect((await send("other", "different")).requestId).not.toBe(f.first.requestId);
    expect((await send("same", f.first.requestId)).requestId).toBe(f.first.requestId);
    await until(() => f.steered.length === 1);
    expect(f.steered[0]!.prompt).toBe("same");
  } finally {
    await f.app.close();
  }
});

testWithApp("a steered reply joins the running request and shares its final answer", async (open) => {
  const f = await fixture(open, "accept");
  try {
    const joined = await f.reply("reply", "Also check the tests");

    expect(joined).toMatchObject({ requestId: f.first.requestId, sessionId: f.first.sessionId, status: "running" });
    await until(() => f.steered.length === 1);
    expect(f.steered[0]!.prompt).toBe("Also check the tests");
    expect(await f.app.deps.sessionQueueEntriesService.listPending()).toHaveLength(0);
    // A retry with the same key recovers the same receipt and does not deliver again.
    expect(await f.reply("reply", "Also check the tests")).toMatchObject({ requestId: f.first.requestId });

    f.finish();
    await until(async () => (await f.receipt("reply")).status === "completed");
    const first = await f.receipt("first");
    const reply = await f.receipt("reply");
    expect(first.status).toBe("completed");
    expect(reply).toMatchObject({ requestId: first.requestId, assistantMessageIds: first.assistantMessageIds });
    expect(reply.assistantMessageIds.at(-1)).toBe("final-1");
    expect(f.steered).toHaveLength(1);
    expect(f.runs).toHaveLength(1);
  } finally {
    await f.app.close();
  }
});

testWithApp("a harness without live input queues the reply as its own request", async (open) => {
  const f = await fixture(open, "unsupported");
  try {
    const queued = await f.reply("reply", "Also check the tests");

    expect(queued.status).toBe("queued");
    expect(queued.requestId).not.toBe(f.first.requestId);
    f.finish();
    await until(() => f.runs.length === 2);
    f.finish(1);
    await until(async () => (await f.receipt("reply")).status === "completed");
    expect((await f.receipt("reply")).assistantMessageIds).toEqual(["working-2", "final-2"]);
    expect((await f.receipt("first")).assistantMessageIds).toEqual(["working-1", "final-1"]);
  } finally {
    await f.app.close();
  }
});

testWithApp("a reply the agent refuses becomes an ordinary queued follow-up", async (open) => {
  const f = await fixture(open, "reject");
  try {
    await f.reply("reply", "Also check the tests");
    await until(async () => (await f.receipt("reply")).status === "queued");

    const requeued = await f.receipt("reply");
    expect(requeued.requestId).not.toBe(f.first.requestId);
    expect(await f.app.deps.sessionQueueEntriesService.listSteeringDeliveries()).toHaveLength(0);
    f.finish();
    await until(() => f.runs.length === 2);
    f.finish(1);
    await until(async () => (await f.receipt("reply")).status === "completed");
    expect((await f.receipt("reply")).assistantMessageIds).toEqual(["working-2", "final-2"]);
    expect((await f.receipt("first")).status).toBe("completed");
  } finally {
    await f.app.close();
  }
});

testWithApp("a reply refused after the person stops the run gets its own queued request", async (open) => {
  const f = await fixture(open, "reject-after-stop");
  try {
    const joined = await f.reply("reply", "Also check the tests");
    expect(joined.requestId).toBe(f.first.requestId);
    await f.app.deps.sessionService.cancel(f.first.sessionId);
    await until(async () => (await f.receipt("first")).status === "cancelled");

    await until(async () => (await f.receipt("reply")).requestId !== f.first.requestId);
    expect(await f.receipt("reply")).toMatchObject({ status: "queued", assistantMessageIds: [] });
  } finally {
    await f.app.close();
  }
});
