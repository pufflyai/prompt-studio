import { expect, spyOn, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { HarnessReattachInput, HarnessResumeInput, HarnessSession, HarnessStartInput } from "pst-api-contracts";
import { createTestApp } from "../../../test-utils/create-test-app";
import { expectRejection } from "../../../test-utils/expect-rejection";
import {
  createTestHarnessRecord,
  createTestHarnessRegistry,
  testHarnessId,
} from "../../harnesses/test-harness-registry";
import { writeHarnessProjectDefaults } from "../../sessions/harness-params";
import { reattachAgentSession } from "../../sessions/spawn-agent";
import { createSessionsApi } from "./sessions";

const fixture = async (
  root?: string,
  {
    emptyConversation = false,
    beforeProviderReturns,
    exitStatus = "completed",
    reattach,
  }: {
    emptyConversation?: boolean;
    beforeProviderReturns?: () => Promise<void>;
    exitStatus?: "completed" | "cancelled";
    reattach?: (input: HarnessReattachInput) => HarnessSession;
  } = {},
) => {
  const prompts: string[] = [];
  let starts = 0;
  const turn = (input: HarnessStartInput | HarnessResumeInput) => {
    starts++;
    prompts.push(input.prompt);
    const offset = "messageOffset" in input ? (input.messageOffset ?? 0) : 0;
    if (!emptyConversation) {
      input.events.push({
        op: "add",
        path: `/messages/${offset}`,
        value: { id: `user-${starts}`, role: "user", parts: [{ type: "text", text: input.prompt }] },
      });
      input.events.push({
        op: "add",
        path: `/messages/${offset + 1}`,
        value: { id: `answer-${starts}`, role: "assistant", parts: [{ type: "text", text: input.prompt }] },
      });
    }
    return { agentSessionId: "native", done: Promise.resolve({ status: exitStatus }), stop: () => {} };
  };
  const registry = () =>
    createTestHarnessRegistry([
      createTestHarnessRecord("receipts", {
        provider: {
          cwdRequirement: "optional",
          params: { planning: { type: "boolean" } },
          start: async (_ctx, input) => {
            const result = turn(input);
            await beforeProviderReturns?.();
            return result;
          },
          resume: (_ctx, input) => turn(input),
          ...(reattach ? { reattach: (_ctx, input) => reattach(input) } : {}),
        },
      }),
    ]);
  const options = {
    ...(root ? { databasePath: join(root, "db"), storageRoot: join(root, "storage") } : {}),
    harnessRegistry: registry(),
  };
  const app = await createTestApp(options);
  const project = await app.deps.projectService.create({ name: "Receipt test" });
  const workspace = await app.deps.workspaceService.ensureDefault({ project_id: project.id, name: "Default" });
  const scope = { projectId: project.id, project: { ...project, shorthand: "R" }, extensionId: "pstdio.test" };
  const api = createSessionsApi(app.deps, scope);
  const request = {
    key: "first",
    target: {
      kind: "new" as const,
      title: "Receipt",
      workspaceId: workspace!.id,
      harness: { harnessId: testHarnessId("receipts") },
    },
    prompt: "Hello",
  };
  return { app, project, workspace, scope, api, request, prompts, starts: () => starts, registry, options };
};

test("concurrent same-key admissions recover the same durable session and correlated result", async () => {
  const f = await fixture();
  const links: unknown[] = [];
  const detach = f.app.eventBus.subscribe((event) => {
    if (event.table === "workspace_sessions" && event.op === "set") links.push(event.data);
  });
  try {
    const receipts = await Promise.all(Array.from({ length: 5 }, () => f.api.submissions.submit(f.request)));
    expect(new Set(receipts.map((r) => r.requestId)).size).toBe(1);
    expect(new Set(receipts.map((r) => r.sessionId)).size).toBe(1);
    const capacity = f.app.deps.localDevice;
    expect(receipts[0]!.deviceId).toBe(capacity.deviceId);
    await settled(f, receipts[0]!.sessionId);
    const recovered = await createSessionsApi(f.app.deps, f.scope).submissions.get({ key: f.request.key });
    expect(recovered).toMatchObject({
      sessionId: receipts[0]!.sessionId,
      requestId: receipts[0]!.requestId,
      status: "completed",
      assistantMessageIds: ["answer-1"],
      exitCause: "completed",
    });
    expect(f.starts()).toBe(1);
    expect(links).toContainEqual(
      expect.objectContaining({ session_id: receipts[0]!.sessionId, workspace_id: f.workspace.id }),
    );
    await expectRejection(f.api.submissions.submit({ ...f.request, prompt: "Changed" })).toThrow(
      "idempotency_conflict",
    );
  } finally {
    detach();
    await f.app.close();
  }
});

test("switch-off racing a guarded admission rolls it back and existing receipts remain recoverable", async () => {
  const f = await fixture();
  const storage = await f.app.deps.extensionStorageService.open({
    owner: { workbenchId: f.project.id, extensionId: f.scope.extensionId },
  });
  const switchState = async (enabled: boolean) => {
    await storage.records.commit({
      operationId: crypto.randomUUID(),
      edits: [{ recordId: "agent-state", replace: { enabled } }],
    });
    const row = await storage.records.read("agent-state");
    return { recordId: row.recordId, revision: row.revision };
  };
  const reachedWorkspace = Promise.withResolvers<void>();
  const resumeAdmission = Promise.withResolvers<void>();
  const loadWorkspace = f.app.deps.workspaceService.get;
  try {
    const precondition = await switchState(true);
    const lookup = spyOn(f.app.deps.workspaceService, "get").mockImplementationOnce(async (id) => {
      reachedWorkspace.resolve();
      await resumeAdmission.promise;
      return loadWorkspace(id);
    });
    const pending = f.api.submissions.submit({ ...f.request, precondition });
    await reachedWorkspace.promise;
    await switchState(false);
    resumeAdmission.resolve();
    await expectRejection(pending).toThrow("saved state changed");
    lookup.mockRestore();
    expect(await f.api.submissions.get({ key: f.request.key })).toBeNull();
    expect(f.starts()).toBe(0);
    const accepted = await f.api.submissions.submit({ ...f.request, precondition: await switchState(true) });
    await switchState(false);
    const recovered = await f.api.submissions.submit({ ...f.request, precondition });
    expect(recovered.requestId).toBe(accepted.requestId);
    await settled(f, accepted.sessionId);
    expect(f.starts()).toBe(1);
    const previous = await f.app.deps.sessionService.get(accepted.sessionId);
    await writeHarnessProjectDefaults(f.app.deps, {
      projectId: f.project.id,
      agentId: f.request.target.harness.harnessId,
      params: { planning: true },
    });
    const followUp = {
      key: "next",
      target: { kind: "existing" as const, sessionId: accepted.sessionId },
      prompt: "Continue the previous task",
    };
    await expectRejection(f.api.submissions.submit({ ...followUp, precondition })).toThrow("saved state changed");
    expect(await f.app.deps.sessionService.get(accepted.sessionId)).toMatchObject({
      params_json: previous?.params_json,
    });
    const saved = await f.api.submissions.submit({ ...followUp, precondition: await switchState(true) });
    await settled(f, saved.sessionId);
    expect((await f.app.deps.sessionService.get(saved.sessionId))?.params_json).toEqual({ planning: true });
  } finally {
    resumeAdmission.resolve();
    await f.app.close();
  }
});

test("admission atomically checks every owned record and recovers receipts before stale guards", async () => {
  const f = await fixture();
  const storage = await f.app.deps.extensionStorageService.open({
    owner: { workbenchId: f.project.id, extensionId: f.scope.extensionId },
  });
  const save = async (recordId: string, enabled: boolean) => {
    await storage.records.commit({ operationId: crypto.randomUUID(), edits: [{ recordId, replace: { enabled } }] });
    const record = await storage.records.read(recordId);
    return { recordId, revision: record.revision };
  };
  const held = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const loadWorkspace = f.app.deps.workspaceService.get;
  try {
    const agent = await save("agent", true);
    const routine = await save("routine", true);
    const lookup = spyOn(f.app.deps.workspaceService, "get").mockImplementationOnce(async (id) => {
      held.resolve();
      await release.promise;
      return loadWorkspace(id);
    });
    const input = { ...f.request, precondition: agent, preconditions: [routine] };
    const pending = f.api.submissions.submit(input);
    await held.promise;
    await save("routine", false);
    release.resolve();
    await expectRejection(pending).toThrow("saved state changed");
    lookup.mockRestore();
    expect(await f.api.submissions.get({ key: input.key })).toBeNull();
    expect(await f.app.deps.sessionService.list(f.project.id)).toHaveLength(0);
    expect(f.starts()).toBe(0);
    const accepted = await f.api.submissions.submit({ ...input, preconditions: [await save("routine", true)] });
    await save("agent", false);
    await save("routine", false);
    expect(await f.api.submissions.submit(input)).toMatchObject({ requestId: accepted.requestId });
    await settled(f, accepted.sessionId);
    expect(f.starts()).toBe(1);
    const guards = [await save("agent", true), await save("routine", true)];
    await save("routine", false);
    const previousSession = await f.app.deps.sessionService.update(accepted.sessionId, {
      params_json: { retiredOption: true },
    });
    const continuation = {
      key: "continuation",
      target: { kind: "existing" as const, sessionId: accepted.sessionId },
      prompt: "Next task",
      preconditions: guards,
    };
    await expectRejection(f.api.submissions.submit(continuation)).toThrow("saved state changed");
    expect(await f.app.deps.sessionService.get(accepted.sessionId)).toEqual(previousSession!);
    expect(await f.app.deps.sessionQueueEntriesService.listPendingBySession(accepted.sessionId)).toHaveLength(0);
    expect(await f.api.submissions.get({ key: "continuation" })).toBeNull();
    expect(f.starts()).toBe(1);

    await f.api.submissions.submit({ ...continuation, preconditions: [guards[0]!, await save("routine", true)] });
    await settled(f, accepted.sessionId);
    expect((await f.app.deps.sessionService.get(accepted.sessionId))?.params_json).toEqual({});
  } finally {
    release.resolve();
    await f.app.close();
  }
});

test("submission guards cannot read another extension and reject missing, deleted or unbounded records", async () => {
  const f = await fixture();
  const open = (extensionId: string) =>
    f.app.deps.extensionStorageService.open({
      owner: { workbenchId: f.project.id, extensionId },
    });
  try {
    const foreign = await open("pstdio.foreign");
    await foreign.records.commit({ operationId: crypto.randomUUID(), edits: [{ recordId: "foreign", replace: {} }] });
    const record = await foreign.records.read("foreign");
    const guard = { recordId: record.recordId, revision: record.revision };
    await expectRejection(f.api.submissions.submit({ ...f.request, preconditions: [guard] })).toThrow(
      "saved state changed",
    );
    const own = await open(f.scope.extensionId);
    await own.records.commit({ operationId: crypto.randomUUID(), edits: [{ recordId: "deleted", replace: {} }] });
    await own.records.commit({ operationId: crypto.randomUUID(), edits: [{ recordId: "deleted", deleted: true }] });
    const deleted = await own.records.read("deleted");
    await expectRejection(
      f.api.submissions.submit({
        ...f.request,
        preconditions: [{ recordId: deleted.recordId, revision: deleted.revision }],
      }),
    ).toThrow("saved state changed");
    await expectRejection(f.api.submissions.submit({ ...f.request, preconditions: [] })).toThrow();
    await expectRejection(f.api.submissions.submit({ ...f.request, preconditions: Array(33).fill(guard) })).toThrow();
    expect(await f.api.submissions.get({ key: f.request.key })).toBeNull();
    expect(f.starts()).toBe(0);
  } finally {
    await f.app.close();
  }
});

test("receipt keys isolate extensions and reject replay after session deletion", async () => {
  const f = await fixture();
  try {
    const receipt = await f.api.submissions.submit(f.request);
    await settled(f, receipt.sessionId);
    expect(
      await createSessionsApi(f.app.deps, { ...f.scope, extensionId: "pstdio.other" }).submissions.get({
        key: f.request.key,
      }),
    ).toBeNull();
    await f.app.deps.sessionService.remove(receipt.sessionId, f.app.deps.fileService);
    await expectRejection(f.api.submissions.submit(f.request)).toThrow("expired_submission_key");
  } finally {
    await f.app.close();
  }
});

const settled = async (f: Awaited<ReturnType<typeof fixture>>, id: string) => {
  const done = Promise.withResolvers<void>();
  const stop = f.app.eventBus.subscribe((event) => {
    if (
      event.table === "sessions" &&
      (event.data as { id: string; status: string }).id === id &&
      (event.data as { status: string }).status === "completed"
    )
      done.resolve();
  });
  try {
    if ((await f.app.deps.sessionService.get(id))?.status !== "completed") await done.promise;
  } finally {
    stop();
  }
};

test("the host dispatches a committed request despite a lost activity acknowledgement", async () => {
  const f = await fixture();
  const publish = spyOn(f.app.deps.activityEventsService, "create").mockRejectedValueOnce(
    new Error("activity publication unavailable"),
  );
  try {
    await expectRejection(f.api.submissions.submit(f.request)).toThrow("activity publication unavailable");
    await f.app.deps.sessionQueueLifecycle.close();
    expect(f.starts()).toBe(1);
    const admitted = await f.api.submissions.get({ key: f.request.key });
    await settled(f, admitted!.sessionId);
    expect(await f.api.submissions.get({ key: f.request.key })).toMatchObject({
      status: "completed",
      assistantMessageIds: ["answer-1"],
    });
  } finally {
    publish.mockRestore();
    await f.app.close();
  }
});

test("retry wakes an admission after the original dispatch wake failed", async () => {
  const f = await fixture();
  const dispatch = spyOn(f.app.deps.sessionQueueLifecycle, "run").mockRejectedValueOnce(new Error("lost wake"));
  try {
    const saved = await f.api.submissions.submit(f.request);
    expect(saved).toMatchObject({ status: "queued" });
    expect(f.starts()).toBe(0);
    const retried = await f.api.submissions.submit(f.request);
    expect(retried.requestId).toBe(saved.requestId);
    await f.app.deps.sessionQueueLifecycle.close();
    expect(f.starts()).toBe(1);
    await settled(f, retried.sessionId);
    expect(await f.api.submissions.get({ key: f.request.key })).toMatchObject({
      status: "completed",
      assistantMessageIds: ["answer-1"],
    });
  } finally {
    dispatch.mockRestore();
    await f.app.close();
  }
});

test("lost acknowledgements recover an admitted queue entry after a full host restart", async () => {
  const root = mkdtempSync(join(tmpdir(), "submission-restart-"));
  const f = await fixture(root);
  let reopened: Awaited<ReturnType<typeof createTestApp>> | undefined;
  try {
    await f.app.deps.sessionQueueLifecycle.close();
    const accepted = await f.api.submissions.submit(f.request);
    expect(f.starts()).toBe(0);
    await f.app.close();
    reopened = await createTestApp({ ...f.options, harnessRegistry: f.registry() });
    await reopened.startupSettled;
    const api = createSessionsApi(reopened.deps, f.scope);
    const retried = await api.submissions.submit(f.request);
    expect(retried.requestId).toBe(accepted.requestId);
    expect(retried.sessionId).toBe(accepted.sessionId);
    expect(retried.deviceId).toBe(accepted.deviceId);
    await settled({ ...f, app: reopened }, accepted.sessionId);
    expect(await api.submissions.get({ key: f.request.key })).toMatchObject({
      status: "completed",
      assistantMessageIds: ["answer-1"],
    });
    expect(f.starts()).toBe(1);
  } finally {
    if (reopened) await reopened.close();
    else await f.app.close();
    rmSync(root, { recursive: true, force: true });
  }
}, 15_000);

test("continuation guards apply once and assistant output stays with its own request", async () => {
  const f = await fixture();
  try {
    const first = await f.api.submissions.submit(f.request);
    await settled(f, first.sessionId);
    const current = (await f.app.deps.sessionService.get(first.sessionId))!;
    const target = {
      kind: "existing" as const,
      sessionId: first.sessionId,
      expectedRun: {
        status: current.status,
        startedAt: current.last_request_started,
        endedAt: current.last_request_ended,
      },
    };
    const input = { key: "next", target, prompt: "Second turn" };
    const next = await f.api.submissions.submit(input);
    await settled(f, next.sessionId);
    expect(await f.api.submissions.submit(input)).toMatchObject({
      requestId: next.requestId,
      status: "completed",
      assistantMessageIds: ["answer-2"],
    });
    expect(await f.api.submissions.get({ key: first.key })).toMatchObject({ assistantMessageIds: ["answer-1"] });
    await expectRejection(f.api.submissions.submit({ ...input, key: "stale" })).toThrow("execution changed");
    expect(await f.api.submissions.get({ key: "stale" })).toBeNull();
    const controller = new AbortController();
    controller.abort();
    await expectRejection(
      createSessionsApi(f.app.deps, { ...f.scope, signal: controller.signal }).submissions.get({ key: first.key }),
    ).toThrow();
    expect(f.starts()).toBe(2);
  } finally {
    await f.app.close();
  }
});

test.each([
  { output: "a reply", ids: ["answer-1"] },
  { output: "an empty conversation", ids: [] },
])("a completed receipt recovers $output after an interrupted receipt write", async ({ ids }) => {
  const root = mkdtempSync(join(tmpdir(), "submission-output-restart-"));
  const f = await fixture(root, { emptyConversation: ids.length === 0 });
  let reopened: Awaited<ReturnType<typeof createTestApp>> | undefined;
  const recordOutput = spyOn(f.app.deps.sessionQueueEntriesService, "recordSubmissionMessages")
    .mockRejectedValueOnce(new Error("Temporary receipt write failure"))
    .mockRejectedValueOnce(new Error("Receipt write still unavailable"));
  try {
    const submitted = await f.api.submissions.submit(f.request);
    await settled(f, submitted.sessionId);
    await f.app.close();
    reopened = await createTestApp({ ...f.options, harnessRegistry: f.registry() });
    await reopened.startupSettled;
    const api = createSessionsApi(reopened.deps, f.scope);
    expect(await api.submissions.get({ key: submitted.key })).toMatchObject({
      status: "completed",
      assistantMessageIds: ids,
    });
    expect(f.starts()).toBe(1);
  } finally {
    recordOutput.mockRestore();
    if (reopened) await reopened.close();
    else await f.app.close();
    rmSync(root, { recursive: true, force: true });
  }
}, 15_000);

test("reading a saved reply settles an interrupted receipt without a restart", async () => {
  const f = await fixture();
  const record = spyOn(f.app.deps.sessionQueueEntriesService, "recordSubmissionMessages")
    .mockRejectedValueOnce(new Error("Temporary receipt write failure"))
    .mockRejectedValueOnce(new Error("Receipt write still unavailable"));
  try {
    const submitted = await f.api.submissions.submit(f.request);
    await settled(f, submitted.sessionId);
    expect(await f.api.submissions.get({ key: submitted.key })).toMatchObject({
      status: "completed",
      assistantMessageIds: ["answer-1"],
    });
    expect(await f.api.submissions.submit(f.request)).toMatchObject({ status: "completed" });
    expect(f.starts()).toBe(1);
  } finally {
    record.mockRestore();
    await f.app.close();
  }
});

test.each([
  [true, false],
  [false, false],
  [false, true],
])("reattached receipt evidence (%s), interrupted write (%s)", async (verified, receiptInterrupted) => {
  let marker: string;
  const f = await fixture(undefined, {
    reattach(input) {
      input.events.push({
        op: "replace",
        path: "/messages",
        value: [
          {
            id: "native-user",
            role: "user",
            parts: [{ type: "text", text: "Hello" }],
            ...(verified ? { harnessRequestId: marker } : {}),
          },
          { id: "native-answer", role: "assistant", parts: [{ type: "text", text: "Done" }] },
        ],
      });
      return { done: Promise.resolve({ status: "completed" }), stop: () => {} };
    },
  });
  const ended = Promise.withResolvers<void>();
  const { sessionService, sessionQueueEntriesService: queue } = f.app.deps;
  const interrupted = receiptInterrupted
    ? spyOn(queue, "recordSubmissionMessages")
        .mockRejectedValueOnce(new Error("Temporary receipt write failure"))
        .mockRejectedValueOnce(new Error("Receipt write still unavailable"))
    : undefined;
  const store = sessionService.store;
  const remove = store.remove;
  const released = spyOn(store, "remove").mockImplementation((...args) => {
    const result = remove(...args);
    ended.resolve();
    return result;
  });
  try {
    const sender = { type: "user" as const, id: "owner", name: "Owner" };
    const session = await sessionService.createQueuedWithEntry({
      project_id: f.project.id,
      title: "Reattach",
      agent: testHarnessId("receipts"),
      request_kind: "start",
      prompt: "Hello",
      sender_json: sender,
      submission: {
        project_id: f.project.id,
        owner_id: "local",
        extension_id: f.scope.extensionId,
        device_id: f.app.deps.localDevice.deviceId,
        key: f.request.key,
        fingerprint: "fixture",
      },
    });
    const [entry] = await queue.listPendingBySession(session.id);
    const claimed = await sessionService.claimQueuedForDispatch(session.id, entry.queue_position);
    await queue.setDispatchSenderBoundary(entry.queue_position, 0, claimed!.last_request_started!);
    marker = `${session.id}:${entry.queue_position}`;
    await reattachAgentSession(
      {
        sessionId: session.id,
        projectId: f.project.id,
        agentId: testHarnessId("receipts"),
        agentSessionId: "native",
        sender,
        prompt: "Hello",
        submittedQueuePosition: entry.queue_position,
      },
      f.app.deps,
    );
    await ended.promise;
    expect(await f.api.submissions.get({ key: f.request.key })).toMatchObject(
      verified
        ? { status: "completed", assistantMessageIds: ["native-answer"] }
        : { status: "failed", exitCause: "worker_lost", assistantMessageIds: [] },
    );
  } finally {
    interrupted?.mockRestore();
    released.mockRestore();
    await f.app.close();
  }
});

test.each([
  { phase: "receipt write", exitStatus: "completed" },
  { phase: "terminal update", exitStatus: "completed" },
  { phase: "terminal update", exitStatus: "cancelled" },
] as const)("Stop during the $phase recovers a saved transcript after a $exitStatus exit", async ({
  phase,
  exitStatus,
}) => {
  const f = await fixture(undefined, { exitStatus });
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const ended = Promise.withResolvers<void>();
  const { sessionService, sessionQueueEntriesService: queue } = f.app.deps;
  const store = sessionService.store;
  const remove = store.remove;
  const retired = spyOn(store, "remove").mockImplementation((...args) => {
    const result = remove(...args);
    ended.resolve();
    return result;
  });
  const record = spyOn(queue, "recordSubmissionMessages")
    .mockImplementationOnce(async () => {
      if (phase === "receipt write") {
        entered.resolve();
        await release.promise;
      }
      throw new Error("Temporary receipt write failure");
    })
    .mockRejectedValueOnce(new Error("Receipt write still unavailable"));
  const transitionStatus = sessionService.transitionStatus;
  const transition = spyOn(sessionService, "transitionStatus").mockImplementation(async (...args) => {
    if (phase === "terminal update" && args[1] === exitStatus && args[2]?.expectedOwner) {
      entered.resolve();
      await release.promise;
    }
    return transitionStatus(...args);
  });
  try {
    const submitted = await f.api.submissions.submit(f.request);
    await entered.promise;
    await sessionService.cancel(submitted.sessionId);
    release.resolve();
    await ended.promise;
    expect(await f.api.submissions.get({ key: submitted.key })).toMatchObject({
      status: "cancelled",
      exitCause: "user_stop",
      assistantMessageIds: ["answer-1"],
    });
  } finally {
    release.resolve();
    transition.mockRestore();
    record.mockRestore();
    retired.mockRestore();
    await f.app.close();
  }
});

test("a transient receipt write failure is retried in the same run", async () => {
  const f = await fixture();
  const record = spyOn(f.app.deps.sessionQueueEntriesService, "recordSubmissionMessages").mockRejectedValueOnce(
    new Error("Temporary receipt write failure"),
  );
  try {
    const submitted = await f.api.submissions.submit(f.request);
    await settled(f, submitted.sessionId);
    expect(await f.api.submissions.get({ key: submitted.key })).toMatchObject({
      status: "completed",
      assistantMessageIds: ["answer-1"],
    });
    expect(f.starts()).toBe(1);
  } finally {
    record.mockRestore();
    await f.app.close();
  }
});

test("a keyed continuation queues without answering an active host question", async () => {
  const f = await fixture();
  const session = await f.app.deps.sessionService.create({
    project_id: f.project.id,
    title: "Waiting",
    agent: testHarnessId("receipts"),
    status: "awaiting_input",
    params_json: { retiredOption: true },
  });
  const owner = f.app.deps.sessionService.store.create(session.id, {
    onApprovalRequest: () => {},
    onQuestionAsked: async () => {},
    onQuestionAnswered: () => {},
  });
  const question = owner.questionService
    .ask({ id: "pending-question", toolUseId: "pending-tool", questions: [{ question: "Which option?" }] })
    .catch(() => undefined);
  try {
    const request = {
      key: "question-continuation",
      target: { kind: "existing" as const, sessionId: session.id },
      prompt: "Another task",
    };
    await expectRejection(
      f.api.submissions.submit({ ...request, precondition: { recordId: "missing", revision: "stale" } }),
    ).toThrow("saved state changed");
    expect(await f.app.deps.sessionService.get(session.id)).toEqual(session);
    const result = await f.api.submissions.submit(request).catch((error) => error);
    expect(owner.questionService.hasPending()).toBe(true);
    expect(result).toMatchObject({ sessionId: session.id, status: "queued" });
    expect((await f.app.deps.sessionService.get(session.id))?.params_json).toEqual({});
    expect(await f.api.submissions.submit(request)).toMatchObject({ requestId: result.requestId, status: "queued" });
    expect(await f.app.deps.sessionQueueEntriesService.listPendingBySession(session.id)).toHaveLength(1);
  } finally {
    owner.questionService.dispose();
    await question;
    f.app.deps.sessionService.store.remove(session.id);
    await f.app.close();
  }
});

test("stopping while the provider reply is being saved preserves it in the cancelled receipt", async () => {
  const f = await fixture();
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const settledReceipt = Promise.withResolvers<void>();
  const queue = f.app.deps.sessionQueueEntriesService;
  const record = queue.recordSubmissionMessages;
  const finish = queue.finishSubmissionAfterCheckpoint;
  const delay = spyOn(queue, "recordSubmissionMessages").mockImplementationOnce(async (...args) => {
    entered.resolve();
    await release.promise;
    await record(...args);
  });
  const settlement = spyOn(queue, "finishSubmissionAfterCheckpoint").mockImplementationOnce(async (...args) => {
    await finish(...args);
    settledReceipt.resolve();
  });
  try {
    const submitted = await f.api.submissions.submit(f.request);
    await entered.promise;
    await f.app.deps.sessionService.cancel(submitted.sessionId);
    expect(await f.api.submissions.get({ key: submitted.key })).toMatchObject({ status: "running" });
    release.resolve();
    await settledReceipt.promise;
    expect(await f.api.submissions.get({ key: submitted.key })).toMatchObject({
      status: "cancelled",
      exitCause: "user_stop",
      assistantMessageIds: ["answer-1"],
    });
  } finally {
    release.resolve();
    delay.mockRestore();
    settlement.mockRestore();
    await f.app.close();
  }
});

test("stopping during provider startup keeps output emitted before the provider returned", async () => {
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const guardRemoved = Promise.withResolvers<void>();
  const f = await fixture(undefined, {
    beforeProviderReturns: async () => {
      entered.resolve();
      await release.promise;
    },
  });
  const queue = f.app.deps.sessionQueueEntriesService;
  const remove = queue.remove;
  const retirement = spyOn(queue, "remove").mockImplementationOnce(async (...args) => {
    const result = await remove(...args);
    guardRemoved.resolve();
    return result;
  });
  try {
    const submitted = await f.api.submissions.submit(f.request);
    await entered.promise;
    await f.app.deps.sessionService.cancel(submitted.sessionId);
    expect(await f.api.submissions.get({ key: submitted.key })).toMatchObject({ status: "running" });
    release.resolve();
    await guardRemoved.promise;
    expect(await f.api.submissions.get({ key: submitted.key })).toMatchObject({
      status: "cancelled",
      exitCause: "user_stop",
      assistantMessageIds: ["answer-1"],
    });
  } finally {
    release.resolve();
    retirement.mockRestore();
    await f.app.close();
  }
});

test("a stopped request settles before its guard is removed after provider startup rejects", async () => {
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const guardRemoved = Promise.withResolvers<void>();
  const f = await fixture(undefined, {
    beforeProviderReturns: async () => {
      entered.resolve();
      await release.promise;
      throw new Error("Provider startup stopped");
    },
  });
  const queue = f.app.deps.sessionQueueEntriesService;
  const remove = queue.remove;
  const retirement = spyOn(queue, "remove").mockImplementationOnce(async (...args) => {
    const result = await remove(...args);
    guardRemoved.resolve();
    return result;
  });
  try {
    const submitted = await f.api.submissions.submit(f.request);
    await entered.promise;
    await f.app.deps.sessionService.cancel(submitted.sessionId);
    release.resolve();
    await guardRemoved.promise;
    expect(await f.api.submissions.get({ key: submitted.key })).toMatchObject({
      status: "cancelled",
      exitCause: "user_stop",
      assistantMessageIds: ["answer-1"],
    });
  } finally {
    release.resolve();
    retirement.mockRestore();
    await f.app.close();
  }
});

test("Stop after a dispatch claim prevents the provider from starting", async () => {
  const f = await fixture();
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const guardRemoved = Promise.withResolvers<void>();
  const attachment = await f.api.uploadAttachment({ name: "note.txt", data: Buffer.from("A note") });
  const files = f.app.deps.fileService;
  const queue = f.app.deps.sessionQueueEntriesService;
  const get = files.get;
  const remove = queue.remove;
  let lookups = 0;
  const gate = spyOn(files, "get").mockImplementation(async (id) => {
    if (id === attachment.fileId && ++lookups === 2) {
      entered.resolve();
      await release.promise;
    }
    return get(id);
  });
  const retirement = spyOn(queue, "remove").mockImplementationOnce(async (...args) => {
    const result = await remove(...args);
    guardRemoved.resolve();
    return result;
  });
  try {
    const submitted = await f.api.submissions.submit({ ...f.request, attachments: [{ file_id: attachment.fileId }] });
    await entered.promise;
    const committed = Promise.withResolvers<void>();
    const detach = f.app.eventBus.subscribe((event) => {
      const data = event.data as { id?: string; status?: string } | undefined;
      if (event.table === "sessions" && data?.id === submitted.sessionId && data.status === "cancelled")
        committed.resolve();
    });
    try {
      const cancelled = f.app.deps.sessionService.cancel(submitted.sessionId);
      await committed.promise;
      release.resolve();
      expect(await cancelled).toMatchObject({ status: "cancelled" });
    } finally {
      detach();
    }
    await guardRemoved.promise;
    expect(f.starts()).toBe(0);
    expect(await f.api.submissions.get({ key: submitted.key })).toMatchObject({ status: "cancelled" });
  } finally {
    release.resolve();
    gate.mockRestore();
    retirement.mockRestore();
    await f.app.close();
  }
});

test("an exact prerelease retry recovers an existing receipt without admitting new work", async () => {
  const f = await fixture();
  try {
    const { sessionService, sessionQueueEntriesService: queue } = f.app.deps;
    const { key, prompt, target } = f.request;
    const request = {
      key,
      prompt,
      target: {
        harness: target.harness,
        instructions: "Approved",
        kind: target.kind,
        title: target.title,
        workspaceId: target.workspaceId,
      },
    };
    const session = await sessionService.createQueuedWithEntry({
      project_id: f.project.id,
      title: target.title,
      agent: target.harness.harnessId,
      request_kind: "start",
      prompt,
      sender_json: { type: "user", id: "owner", name: "Owner" },
      submission: {
        project_id: f.project.id,
        owner_id: "local",
        extension_id: f.scope.extensionId,
        device_id: f.app.deps.localDevice.deviceId,
        key,
        fingerprint: createHash("sha256").update(JSON.stringify(request)).digest("hex"),
      },
    });
    const [entry] = await queue.listPendingBySession(session.id);
    await queue.removePending(entry.queue_position);
    expect(await f.api.submissions.submit(request)).toMatchObject({ sessionId: session.id, status: "cancelled" });
    await expectRejection(f.api.submissions.submit(f.request)).toThrow("idempotency_conflict");
    await expectRejection(f.api.submissions.submit({ ...request, key: "fresh" })).toThrow("workspace");
    expect(await f.api.submissions.get({ key: "fresh" })).toBeNull();
    expect(f.starts()).toBe(0);
  } finally {
    await f.app.close();
  }
});

test("a queued extension start dispatches its saved prompt once after caller abort", async () => {
  const f = await fixture();
  const controller = new AbortController();
  const release = Promise.withResolvers<void>();
  const queue = f.app.deps.sessionQueueEntriesService;
  const list = queue.listPendingPositions;
  const gate = spyOn(queue, "listPendingPositions").mockImplementation(async (id) => {
    await release.promise;
    return list(id);
  });
  try {
    const caller = createSessionsApi(f.app.deps, { ...f.scope, signal: controller.signal });
    const { sessionId } = await caller.submissions.submit(f.request);
    controller.abort();
    expect(await queue.listPendingBySession(sessionId)).toEqual([
      expect.objectContaining({ prompt: f.request.prompt, request_kind: "start" }),
    ]);
    expect(f.starts()).toBe(0);
    release.resolve();
    await settled(f, sessionId);
    expect(await f.api.submissions.submit(f.request)).toMatchObject({ sessionId, status: "completed" });
    expect(f.prompts).toEqual([f.request.prompt]);
  } finally {
    release.resolve();
    gate.mockRestore();
    await f.app.close();
  }
});

test.each(["direct", "queued"])("abort before the %s initial prompt write prevents admission", async (mode) => {
  const f = await fixture();
  const controller = new AbortController();
  const { sessionService: sessions, sessionQueueEntriesService: queue } = f.app.deps;
  const create = queue.createDispatchStarted;
  const submit = sessions.createQueuedWithEntry;
  const abort = () => controller.abort(new Error("Command ended before admission"));
  let directId: string | undefined;
  const direct = spyOn(queue, "createDispatchStarted").mockImplementationOnce((...args) => {
    directId = args[0].session_id;
    abort();
    return create(...args);
  });
  const queued = spyOn(sessions, "createQueuedWithEntry").mockImplementationOnce((...args) => {
    abort();
    return submit(...args);
  });
  try {
    const caller = createSessionsApi(f.app.deps, { ...f.scope, signal: controller.signal });
    const starting =
      mode === "direct"
        ? caller.create({ ...f.request.target, prompt: f.request.prompt })
        : caller.submissions.submit(f.request);
    await expectRejection(starting).toThrow("Command ended before admission");
    if (mode === "direct") expect(await sessions.get(directId!)).toMatchObject({ status: "cancelled" });
    expect(await f.api.submissions.get({ key: f.request.key })).toBeNull();
    expect(await queue.listPendingPositions()).toEqual([]);
    expect(await queue.listDispatchStarted()).toEqual([]);
    expect(f.starts()).toBe(0);
  } finally {
    direct.mockRestore();
    queued.mockRestore();
    await f.app.close();
  }
});

test("abort after the first prompt commits cannot revoke dispatch before create returns", async () => {
  const f = await fixture();
  const controller = new AbortController();
  const queue = f.app.deps.sessionQueueEntriesService;
  const create = queue.createDispatchStarted;
  const admission = spyOn(queue, "createDispatchStarted").mockImplementationOnce(async (...args) => {
    const entry = await create(...args);
    controller.abort();
    return entry;
  });
  try {
    const caller = createSessionsApi(f.app.deps, { ...f.scope, signal: controller.signal });
    const { id } = await caller.create({ ...f.request.target, prompt: f.request.prompt });
    await settled(f, id);
    expect(f.prompts).toEqual([f.request.prompt]);
  } finally {
    admission.mockRestore();
    await f.app.close();
  }
});
