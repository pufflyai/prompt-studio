import { expect, setDefaultTimeout, test } from "bun:test";
import { appendFile } from "node:fs/promises";
import type { HarnessStartInput, SessionSubmissionReceipt } from "pstdio-api-contracts";
import { createTestApp } from "../../../test-utils/create-test-app";
import { expectRejection } from "../../../test-utils/expect-rejection";
import {
  createTestHarnessRecord,
  createTestHarnessRegistry,
  testHarnessId,
} from "../../harnesses/test-harness-registry";
import { reattachAgentSession, resumeAgentSession } from "../../sessions/spawn-agent";
import { createSessionsApi } from "./sessions";

setDefaultTimeout(30_000);

async function fixture(supported = true, startGate?: Promise<void>) {
  const starts: HarnessStartInput[] = [];
  const done = Promise.withResolvers<{ status: "completed" | "cancelled" }>();
  let stopped = 0;
  let stopAttempts = 0;
  let stopFails = false;
  let answerText = "Inert review output";
  const app = await createTestApp({
    harnessRegistry: createTestHarnessRegistry([
      createTestHarnessRecord("restricted", {
        provider: {
          cwdRequirement: "optional",
          capabilities: () => (supported ? ["PromptOnlySessions"] : []),
          start: async (_ctx, input) => {
            starts.push(input);
            await startGate;
            input.events.push({
              op: "add",
              path: "/messages/0",
              value: { id: "user", role: "user", parts: [{ type: "text", text: input.prompt }] },
            });
            input.events.push({
              op: "add",
              path: "/messages/1",
              value: { id: "answer", role: "assistant", parts: [{ type: "text", text: answerText }] },
            });
            return {
              agentSessionId: "inert-native",
              done: done.promise,
              stop: () => {
                stopAttempts++;
                if (stopFails) throw new Error("Inert cleanup failure");
                stopped++;
                done.resolve({ status: "cancelled" });
              },
            };
          },
        },
      }),
    ]),
  });
  const project = await app.deps.projectService.create({ name: "Inert restricted review" });
  const workspace = await app.deps.workspaceService.ensureDefault({ project_id: project.id, name: "Default" });
  const scope = { projectId: project.id, project: { ...project, shorthand: "R" }, extensionId: "pstdio.test" };
  const sessions = createSessionsApi(app.deps, scope);
  const input = {
    contractVersion: 1 as const,
    key: "review",
    title: "Inert restricted review",
    harness: { harnessId: testHarnessId("restricted") },
    workspaceId: workspace.id,
    prompt: "Review this supplied fixture only.",
    limits: { timeoutMs: 30_000, maxOutputBytes: 1024 },
  };
  return {
    app,
    scope,
    sessions,
    input,
    starts,
    done,
    stopped: () => stopped,
    stopAttempts: () => stopAttempts,
    failStops: (value: boolean) => {
      stopFails = value;
    },
    answer: (text: string) => {
      answerText = text;
    },
  };
}
async function waitFor(predicate: () => boolean) {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline && !predicate()) await Bun.sleep(10);
  expect(predicate()).toBe(true);
}

test("unsupported providers reject restricted admission before a session or ordinary harness starts", async () => {
  const f = await fixture(false);
  try {
    expect(await f.sessions.restricted!.capability({ harnessId: f.input.harness.harnessId })).toMatchObject({
      contractVersion: 1,
      supported: false,
    });
    await expectRejection(f.sessions.restricted!.submit(f.input)).toThrow("restricted_execution_unavailable");
    expect(f.starts).toHaveLength(0);
    expect((await f.sessions.query()).items).toHaveLength(0);
  } finally {
    await f.app.close();
  }
});
test("qualified admission preserves immutable policy and recovers one exact request", async () => {
  const f = await fixture();
  try {
    const first = await f.sessions.restricted!.submit(f.input);
    const second = await createSessionsApi(f.app.deps, f.scope).restricted!.submit(f.input);
    expect(second.requestId).toBe(first.requestId);
    await waitFor(() => f.starts.length === 1);
    expect(f.starts[0]?.restriction).toMatchObject({ kind: "prompt-only-v1", maxOutputBytes: 1024 });
    expect(f.starts[0]?.cwd).toBeUndefined();
    expect(f.starts[0]?.workspace).toBeUndefined();
    await expectRejection(f.sessions.followup({ sessionId: first.sessionId, prompt: "Broaden authority" })).toThrow(
      "sealed",
    );
    expect(await f.sessions.getForkState(first.sessionId)).toMatchObject({ supported: false });
    await expectRejection(f.sessions.fork(first.sessionId)).toThrow("sealed");
    await expectRejection(
      f.sessions.invokeHarnessOperation(first.sessionId, { kind: "command", text: "/unsafe" }),
    ).toThrow("sealed");
    await f.sessions.restricted!.cancel({ key: f.input.key });
    expect(f.stopped()).toBe(1);
    expect((await f.sessions.restricted!.get({ key: f.input.key }))?.status).toBe("cancelled");
  } finally {
    await f.app.close();
  }
});
test("cancellation fences a key before admission and survives API recreation", async () => {
  const f = await fixture();
  try {
    await f.sessions.restricted!.cancel({ key: f.input.key });
    await expectRejection(createSessionsApi(f.app.deps, f.scope).restricted!.submit(f.input)).toThrow(
      "restricted_session_cancelled",
    );
    expect(f.starts).toHaveLength(0);
  } finally {
    await f.app.close();
  }
});
test("a restricted request deadline awaits native cleanup before terminal cancellation", async () => {
  const f = await fixture();
  try {
    const receipt = await f.sessions.restricted!.submit({
      ...f.input,
      limits: { ...f.input.limits, timeoutMs: 10_000 },
    });
    await waitFor(() => f.stopped() === 1);
    let terminal = await f.sessions.restricted!.get({ key: receipt.key });
    for (let attempt = 0; attempt < 200 && terminal?.status !== "cancelled"; attempt++) {
      await Bun.sleep(10);
      terminal = await f.sessions.restricted!.get({ key: receipt.key });
    }
    expect(terminal?.status).toBe("cancelled");
    expect(await f.sessions.restricted!.output({ key: receipt.key })).toBeNull();
  } finally {
    await f.app.close();
  }
});

async function waitReceipt(
  f: Awaited<ReturnType<typeof fixture>>,
  key: string,
  status: SessionSubmissionReceipt["status"],
) {
  let receipt = await f.sessions.restricted!.get({ key });
  for (let attempt = 0; attempt < 200 && receipt?.status !== status; attempt++) {
    await Bun.sleep(10);
    receipt = await f.sessions.restricted!.get({ key });
  }
  expect(receipt?.status).toBe(status);
  return receipt!;
}

test("bounded source and output contain only the exact authorized request", async () => {
  const f = await fixture();
  try {
    const admitted = await f.sessions.restricted!.submit(f.input);
    await waitFor(() => f.starts.length === 1);
    f.done.resolve({ status: "completed" });
    const receipt = await waitReceipt(f, f.input.key, "completed");
    expect(await f.sessions.restricted!.output({ key: f.input.key })).toMatchObject({
      receipt: { sessionId: receipt.sessionId, requestId: receipt.requestId, key: f.input.key },
      text: "Inert review output",
    });
    const source = await f.sessions.restricted!.source({
      sessionId: receipt.sessionId,
      requestId: receipt.requestId,
      maxBytes: 128 * 1024,
    });
    expect(source.messages.map((message) => message.id)).toEqual(["user", "answer"]);
    await expectRejection(
      f.sessions.restricted!.source({ sessionId: receipt.sessionId, requestId: receipt.requestId, maxBytes: 1 }),
    ).toThrow("restricted_source_limit");
    await expectRejection(
      createSessionsApi(f.app.deps, { ...f.scope, extensionId: "pstdio.foreign" }).restricted!.source({
        sessionId: receipt.sessionId,
        requestId: receipt.requestId,
        maxBytes: 128 * 1024,
      }),
    ).toThrow("restricted_source_unavailable");
    await expectRejection(
      f.sessions.restricted!.source({ sessionId: receipt.sessionId, requestId: "foreign:1", maxBytes: 128 * 1024 }),
    ).toThrow("restricted_source_request_mismatch");
    await expectRejection(
      f.sessions.restricted!.submit({ ...f.input, limits: { ...f.input.limits, maxOutputBytes: 512 } }),
    ).toThrow("idempotency_conflict");
    expect(admitted.sessionId).toBe(receipt.sessionId);
    expect(f.starts).toHaveLength(1);
  } finally {
    await f.app.close();
  }
});
test("output overflow stops the native fixture and cannot become successful output", async () => {
  const f = await fixture();
  try {
    f.answer("x".repeat(1025));
    const receipt = await f.sessions.restricted!.submit(f.input);
    await waitReceipt(f, receipt.key, "cancelled");
    expect(f.stopped()).toBe(1);
    expect(await f.sessions.restricted!.output({ key: receipt.key })).toBeNull();
  } finally {
    await f.app.close();
  }
});

test("a changed authoritative checkpoint cannot supply restricted output", async () => {
  const f = await fixture();
  try {
    await f.sessions.restricted!.submit(f.input);
    await waitFor(() => f.starts.length === 1);
    f.done.resolve({ status: "completed" });
    const receipt = await waitReceipt(f, f.input.key, "completed");
    const session = await f.app.deps.sessionService.get(receipt.sessionId);
    const file = await f.app.deps.fileService.get(session!.session_file_id!);
    await appendFile(file!.storage_path, " ");
    await expectRejection(f.sessions.restricted!.output({ key: f.input.key })).toThrow("restricted_source_changed");
  } finally {
    await f.app.close();
  }
});

test("cancellation waits for a delayed native start and its cleanup before reporting terminal", async () => {
  const gate = Promise.withResolvers<void>();
  const f = await fixture(true, gate.promise);
  try {
    const receipt = await f.sessions.restricted!.submit(f.input);
    await waitFor(() => f.starts.length === 1);
    let acknowledged = false;
    const cancelling = f.sessions.restricted!.cancel({ key: f.input.key }).then(() => {
      acknowledged = true;
    });
    await waitFor(() => f.starts[0]?.signal?.aborted === true);
    expect(acknowledged).toBe(false);
    expect(f.stopped()).toBe(0);
    expect(f.starts[0]?.signal?.aborted).toBe(true);
    expect((await f.sessions.restricted!.get({ key: f.input.key }))?.status).not.toBe("cancelled");
    gate.resolve();
    await cancelling;
    expect(f.stopped()).toBe(1);
    expect((await f.sessions.restricted!.get({ key: receipt.key }))?.status).toBe("cancelled");
  } finally {
    gate.resolve();
    await f.app.close();
  }
});
test("a foreign device cannot read output or acknowledge cancellation for this device", async () => {
  const f = await fixture();
  const capacity = f.app.deps.workspaceCapacityService;
  const deviceId = capacity.deviceId;
  try {
    await f.sessions.restricted!.submit(f.input);
    await waitFor(() => f.starts.length === 1);
    f.done.resolve({ status: "completed" });
    await waitReceipt(f, f.input.key, "completed");
    Object.defineProperty(capacity, "deviceId", { configurable: true, value: "foreign-device" });
    await expectRejection(f.sessions.restricted!.get({ key: f.input.key })).toThrow(
      "restricted_session_device_mismatch",
    );
    await expectRejection(f.sessions.restricted!.output({ key: f.input.key })).toThrow(
      "restricted_session_device_mismatch",
    );
    await expectRejection(f.sessions.restricted!.cancel({ key: f.input.key })).toThrow(
      "restricted_session_device_mismatch",
    );
    Object.defineProperty(capacity, "deviceId", { configurable: true, value: deviceId });
    expect((await f.sessions.restricted!.get({ key: f.input.key }))?.status).toBe("completed");
    expect((await f.sessions.restricted!.output({ key: f.input.key }))?.text).toBe("Inert review output");
  } finally {
    Object.defineProperty(capacity, "deviceId", { configurable: true, value: deviceId });
    await f.app.close();
  }
});
test("a synchronous native stop error stays a failed cleanup promise and can be retried", async () => {
  const f = await fixture();
  try {
    f.failStops(true);
    await f.sessions.restricted!.submit({ ...f.input, limits: { ...f.input.limits, timeoutMs: 10_000 } });
    await waitFor(() => f.stopAttempts() > 0);
    expect(f.stopped()).toBe(0);
    expect((await f.sessions.restricted!.get({ key: f.input.key }))?.status).not.toBe("cancelled");
    f.failStops(false);
    await f.sessions.restricted!.cancel({ key: f.input.key });
    expect(f.stopped()).toBe(1);
    expect((await f.sessions.restricted!.get({ key: f.input.key }))?.status).toBe("cancelled");
  } finally {
    f.failStops(false);
    await f.app.close();
  }
});

test("failed cleanup after delayed startup retains the native handle for a real retry", async () => {
  const gate = Promise.withResolvers<void>();
  const f = await fixture(true, gate.promise);
  try {
    f.failStops(true);
    const receipt = await f.sessions.restricted!.submit(f.input);
    await waitFor(() => f.starts.length === 1);
    const cancelling = f.sessions.restricted!.cancel({ key: f.input.key });
    const rejected = expectRejection(cancelling).toThrow("Inert cleanup failure");
    await waitFor(() => f.starts[0]?.signal?.aborted === true);
    gate.resolve();
    await rejected;
    await Bun.sleep(50);
    expect(f.stopped()).toBe(0);
    expect((await f.sessions.restricted!.get({ key: receipt.key }))?.status).not.toBe("cancelled");
    expect(f.app.deps.sessionService.store.get(receipt.sessionId)?.session).toBeTruthy();
    f.failStops(false);
    await f.sessions.restricted!.cancel({ key: f.input.key });
    expect(f.stopped()).toBe(1);
    expect((await f.sessions.restricted!.get({ key: receipt.key }))?.status).toBe("cancelled");
    expect(f.app.deps.sessionService.store.get(receipt.sessionId)).toBeNull();
    expect(await f.app.deps.sessionService.remove(receipt.sessionId, f.app.deps.fileService)).toMatchObject({
      status: "removed",
    });
  } finally {
    gate.resolve();
    f.failStops(false);
    await f.app.close();
  }
});

test("caller-record Off guards fence fresh restricted admission without invalidating accepted recovery", async () => {
  const f = await fixture();
  try {
    const storage = await f.app.deps.extensionStorageService.open({
      owner: { workbenchId: f.scope.projectId, extensionId: f.scope.extensionId },
    });
    const records = storage.scopedRecords("project", f.scope.projectId);
    const id = records.id("agent:state");
    await records.commit({ operationId: "on", edits: [{ recordId: id, replace: { enabled: true } }] });
    const on = await records.read(id);
    await records.commitIfCurrent({
      operationId: "off",
      edits: [{ recordId: id, expectedRevision: on.revision, set: { "/enabled": false } }],
    });
    await expectRejection(
      f.sessions.restricted!.submit({
        ...f.input,
        precondition: { recordId: id, revision: on.revision },
      }),
    ).toThrow("saved state changed");
    expect(f.starts).toHaveLength(0);
    expect((await f.sessions.query()).items).toHaveLength(0);
    const off = await records.read(id);
    await records.commitIfCurrent({
      operationId: "on-again",
      edits: [{ recordId: id, expectedRevision: off.revision, set: { "/enabled": true } }],
    });
    const current = await records.read(id);
    const accepted = await f.sessions.restricted!.submit({
      ...f.input,
      precondition: { recordId: id, revision: current.revision },
    });
    await records.commitIfCurrent({
      operationId: "off-after-admission",
      edits: [{ recordId: id, expectedRevision: current.revision, set: { "/enabled": false } }],
    });
    const recovered = await f.sessions.restricted!.submit({
      ...f.input,
      precondition: { recordId: id, revision: "different-stale-guard" },
    });
    expect(recovered.requestId).toBe(accepted.requestId);
    await waitFor(() => f.starts.length === 1);
    await f.sessions.restricted!.cancel({ key: f.input.key });
  } finally {
    await f.app.close();
  }
});

test("native completion during failed cleanup remains pending and retryable without rejecting host done", async () => {
  const f = await fixture();
  try {
    f.failStops(true);
    const receipt = await f.sessions.restricted!.submit(f.input);
    await waitFor(() => f.app.deps.sessionService.store.get(receipt.sessionId)?.session != null);
    await expectRejection(f.sessions.restricted!.cancel({ key: f.input.key })).toThrow("Inert cleanup failure");
    f.done.resolve({ status: "completed" });
    await Bun.sleep(50);
    expect((await f.sessions.restricted!.get({ key: receipt.key }))?.status).not.toBe("cancelled");
    expect(f.app.deps.sessionService.store.get(receipt.sessionId)?.session).toBeTruthy();
    f.failStops(false);
    await f.sessions.restricted!.cancel({ key: f.input.key });
    await waitFor(() => f.app.deps.sessionService.store.get(receipt.sessionId) === null);
    expect(f.stopped()).toBe(1);
    expect((await f.sessions.restricted!.get({ key: receipt.key }))?.status).toBe("cancelled");
  } finally {
    f.failStops(false);
    await f.app.close();
  }
});

test("sealed resume and reattach preflight preserves the current native owner without stopping it", async () => {
  const f = await fixture();
  try {
    const receipt = await f.sessions.restricted!.submit(f.input);
    await waitFor(() => f.app.deps.sessionService.store.get(receipt.sessionId)?.session != null);
    const owner = f.app.deps.sessionService.store.get(receipt.sessionId);
    const input = {
      sessionId: receipt.sessionId,
      projectId: f.scope.projectId,
      agentId: f.input.harness.harnessId,
      agentSessionId: "inert-native",
      prompt: "Broaden authority",
    };
    await expectRejection(resumeAgentSession(input, f.app.deps)).toThrow("sealed");
    expect(f.app.deps.sessionService.store.get(receipt.sessionId)).toBe(owner);
    await expectRejection(reattachAgentSession(input, f.app.deps)).toThrow("sealed");
    expect(f.app.deps.sessionService.store.get(receipt.sessionId)).toBe(owner);
    expect(f.stopped()).toBe(0);
    await f.sessions.restricted!.cancel({ key: f.input.key });
  } finally {
    await f.app.close();
  }
});
