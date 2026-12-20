import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { OpenAPIHono } from "@hono/zod-openapi";
import type { HarnessEventSink, HarnessSession, SessionMessage } from "pstdio-api-contracts";
import {
  backendWorkerCommand,
  createExtensionProcessEnvironment,
  HANDLER_MARKER,
  startBackendWorker,
} from "pstdio-extensions";
import { createSessionService } from "../../services/session-service";
import { createTestApp } from "../../test-utils/create-test-app";
import { folderProjectInput } from "../../test-utils/folder-project-input";
import { openSessionStream } from "../../test-utils/session-stream";
import type { AppBindings } from "../../types";
import { createTestHarnessRecord, createTestHarnessRegistry, testHarnessId } from "../harnesses/test-harness-registry";
import { checkpointFileService, createTrackedSessionStore } from "./session-store.test-utils";
import { resolveOrphanedSessions } from "./startup";

const FAKE_ID = testHarnessId("fake");
const OPENCODE_ID = testHarnessId("opencode");

let app: OpenAPIHono<AppBindings>;
let close: () => Promise<void>;
let tempRoot: string;

// Mirrors the canonical fake harness: pushes a user + assistant message then completes shortly after.
const createFakeProvider = () => {
  const sessions = new Map<string, SessionMessage[]>();

  const message = (agentSessionId: string, index: number, role: SessionMessage["role"], text: string) => ({
    id: `${agentSessionId}-msg-${index}`,
    role,
    parts: [{ type: "text" as const, text }],
  });

  const pushMessages = (events: HarnessEventSink, startIndex: number, messages: SessionMessage[]) => {
    for (const [offset, value] of messages.entries()) {
      events.push({ op: "add", path: `/messages/${startIndex + offset}`, value });
    }
  };

  const session = (agentSessionId: string): HarnessSession => ({
    agentSessionId,
    done: new Promise((resolve) => setTimeout(() => resolve({ status: "completed" }), 50)),
    stop: () => {},
  });

  return {
    start: (_ctx: unknown, input: { prompt: string; events: HarnessEventSink }) => {
      const agentSessionId = `fake-${crypto.randomUUID()}`;
      const messages = [
        message(agentSessionId, 0, "user", input.prompt),
        message(agentSessionId, 1, "assistant", `Fake Agent: completed "${input.prompt}"`),
      ];
      sessions.set(agentSessionId, messages);
      pushMessages(input.events, 0, messages);
      return session(agentSessionId);
    },
    resume: (_ctx: unknown, input: { prompt: string; agentSessionId: string; events: HarnessEventSink }) => {
      const existing = sessions.get(input.agentSessionId) ?? [];
      const startIndex = existing.length;
      const messages = [
        message(input.agentSessionId, startIndex, "user", input.prompt),
        message(input.agentSessionId, startIndex + 1, "assistant", `Fake Agent: follow-up "${input.prompt}"`),
      ];
      sessions.set(input.agentSessionId, [...existing, ...messages]);
      pushMessages(input.events, startIndex, messages);
      return session(input.agentSessionId);
    },
    getMessages: (_ctx: unknown, input: { agentSessionId: string }) => sessions.get(input.agentSessionId) ?? [],
  };
};

const waitForSessionStatus = async (sessionId: string, expectedStatus: string) => {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const res = await app.request(`/v1/sessions/${sessionId}`);
    const body = await res.json();
    if (body.status === expectedStatus) return body;
    await Bun.sleep(50);
  }
  throw new Error(`Session ${sessionId} did not reach status ${expectedStatus}`);
};

beforeAll(async () => {
  tempRoot = mkdtempSync(join(tmpdir(), "pstdio-startup-test-"));

  ({ app, close } = await createTestApp({
    databasePath: ":memory:",
    storageRoot: join(tempRoot, "storage"),
    harnessRegistry: createTestHarnessRegistry([createTestHarnessRecord("fake", { provider: createFakeProvider() })]),
  }));
});

afterAll(async () => {
  await close();
  rmSync(tempRoot, { recursive: true, force: true });
});

describe("resolveOrphanedSessions (via createApp startup)", () => {
  test("stream waits for an active owner without rewriting the stored status", async () => {
    const projectRes = await app.request("/v1/projects", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(folderProjectInput({ name: "Startup Sweep Project" })),
    });
    const project = await projectRes.json();

    const createRes = await app.request("/v1/sessions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        project_id: project.id,
        title: "Will become stale",
        prompt: "hello",
        agent: FAKE_ID,
      }),
    });
    const session = await createRes.json();
    await waitForSessionStatus(session.id, "completed");

    // Force back to in_progress (simulates server restart losing the session handle)
    await app.request(`/v1/sessions/${session.id}/status`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status: "in_progress" }),
    });

    const streamRes = await openSessionStream(app, session.id);
    const reader = streamRes.body!.getReader();
    const decoder = new TextDecoder();
    let body = "";
    try {
      while (!body.includes("event: ready")) {
        const chunk = await reader.read();
        if (chunk.done) break;
        body += decoder.decode(chunk.value, { stream: true });
      }
      // The stream keeps waiting for an owner instead of ending the stale run.
      const next = await Promise.race([reader.read(), Bun.sleep(1_200).then(() => null)]);
      expect(next).toBeNull();
      const stored = await app.request(`/v1/sessions/${session.id}`);
      expect((await stored.json()).status).toBe("in_progress");
    } finally {
      await reader.cancel();
    }
  });
});

describe("resolveOrphanedSessions abort", () => {
  test("stops resolving sessions when signal is aborted", async () => {
    // Create a project and multiple stale sessions
    const projectRes = await app.request("/v1/projects", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(folderProjectInput({ name: "Abort Test Project" })),
    });
    const project = await projectRes.json();

    const sessionIds: string[] = [];
    for (let i = 0; i < 3; i++) {
      const createRes = await app.request("/v1/sessions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          project_id: project.id,
          title: `stale-${i}`,
          prompt: "hello",
          agent: FAKE_ID,
        }),
      });
      const session = await createRes.json();
      await waitForSessionStatus(session.id, "completed");

      // Force back to in_progress
      await app.request(`/v1/sessions/${session.id}/status`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status: "in_progress" }),
      });
      sessionIds.push(session.id);
    }

    // Abort immediately
    const controller = new AbortController();
    controller.abort();

    const deps = {
      repoService: {},
      harnessRegistry: createTestHarnessRegistry([createTestHarnessRecord("fake")]),
      eventBus: { emit: () => {} },
      fileService: checkpointFileService,
      workspaceSessionService: { getWorkspaceBySessionId: async () => null },
      sessionQueueEntriesService: {
        recordSubmissionMessages: async () => {},
        listDispatchStarted: async () => [],
        remove: async () => {},
      },
      sessionService: {
        store: { get: () => undefined },
        listActive: async () => {
          const results = [];
          for (const id of sessionIds) {
            const res = await app.request(`/v1/sessions/${id}`);
            results.push(await res.json());
          }
          return results;
        },
        transitionStatus: async (id: string, status: string) => {
          const res = await app.request(`/v1/sessions/${id}/status`, {
            method: "PATCH",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ status }),
          });
          return await res.json();
        },
      },
      db: {},
    } as unknown as Parameters<typeof resolveOrphanedSessions>[0];

    await resolveOrphanedSessions(deps, controller.signal);

    // All sessions should still be in_progress (none resolved)
    for (const id of sessionIds) {
      const res = await app.request(`/v1/sessions/${id}`);
      const body = await res.json();
      expect(body.status).toBe("in_progress");
    }
  });
});

describe("resolveOrphanedSessions resolution", () => {
  test("message lookup success does not imply completed", async () => {
    const staleSession = {
      id: "session-with-messages",
      agent: FAKE_ID,
      agent_session_id: "agent-session-with-messages",
      project_id: null,
    };
    const transitionStatus = mock(async () => ({ ...staleSession, status: "disconnected" }));

    const deps = {
      repoService: {},
      harnessRegistry: createTestHarnessRegistry([
        createTestHarnessRecord("fake", {
          provider: {
            getMessages: () => [
              { id: "m1", role: "assistant", parts: [{ type: "text", text: "hello" }] } as SessionMessage,
            ],
          },
        }),
      ]),
      eventBus: { emit: () => {} },
      fileService: checkpointFileService,
      workspaceSessionService: { getWorkspaceBySessionId: async () => null },
      sessionService: {
        store: { get: () => undefined },
        listActive: async () => [staleSession],
        transitionStatus,
      },
      db: {},
    } as unknown as Parameters<typeof resolveOrphanedSessions>[0];

    await resolveOrphanedSessions(deps);

    expect(transitionStatus).toHaveBeenCalledWith(staleSession.id, "disconnected", expect.anything());
  });

  test.each([null, "/ready"])("reattaches orphan with workspace root %s", async (root) => {
    const staleSession = {
      id: "session-reattach",
      last_request_started: "current",
      agent: OPENCODE_ID,
      agent_session_id: "oc-xyz",
      cwd: "/work",
      project_id: "p1",
    };
    const reattach = mock(
      (_ctx: unknown, _input: unknown): HarnessSession => ({
        agentSessionId: "oc-xyz",
        done: new Promise(() => {}),
        stop: () => {},
        timeoutStrategy: "provider",
      }),
    );
    const transitionStatus = mock(async () => ({ ...staleSession, status: "disconnected" }));
    const store = createTrackedSessionStore();

    const deps = {
      repoService: {},
      harnessRegistry: createTestHarnessRegistry([
        createTestHarnessRecord("opencode", {
          provider: {
            capabilities: () => ["SessionReattach"],
            reattach,
          },
        }),
      ]),
      eventBus: { emit: () => {} },
      fileService: checkpointFileService,
      workspaceSessionService: {
        getWorkspaceBySessionId: async () => root && { id: "ws", provider_state: "ready", root_path: root },
      },
      sessionQueueEntriesService: {
        recordSubmissionMessages: async () => {},
        listDispatchStarted: async (id: string) => [
          { session_id: id, queue_position: 1, sender_json: { runStartedAt: "previous" } },
          { session_id: id, queue_position: 2, sender_json: { runStartedAt: "current" } },
        ],
        remove: async () => {},
      },
      sessionService: {
        store,
        get: async () => staleSession,
        update: async () => staleSession,
        listActive: async () => [staleSession],
        transitionStatus,
      },
      db: {},
    } as unknown as Parameters<typeof resolveOrphanedSessions>[0];

    await resolveOrphanedSessions(deps);

    expect(store.get(staleSession.id)?.submissionCheckpointPosition).toBe(2);
    expect(reattach).toHaveBeenCalledTimes(1);
    expect(reattach).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ sessionId: "session-reattach", agentSessionId: "oc-xyz", cwd: root ?? "/work" }),
    );
    expect(transitionStatus).not.toHaveBeenCalled();
  });
});

describe("resolveOrphanedSessions reattach failures", () => {
  test("keeps retrying a transient reattach while the session remains active", async () => {
    const staleSession = {
      id: "session-reattach-fail",
      agent: OPENCODE_ID,
      agent_session_id: "oc-err",
      cwd: "/work",
      project_id: "p1",
    };
    const transitionStatus = mock(async () => ({ ...staleSession, status: "disconnected" }));
    const store = createTrackedSessionStore();
    const controller = new AbortController();
    let reattachAttempts = 0;
    let providerSignal: AbortSignal | undefined;
    const lateReattach = Promise.withResolvers<HarnessSession>();
    const stopLateSession = mock(() => {});
    const reattach = mock((_ctx: unknown, input: unknown) => {
      reattachAttempts += 1;
      if (reattachAttempts === 4) {
        providerSignal = (input as { signal?: AbortSignal }).signal;
        controller.abort();
        return lateReattach.promise;
      }
      throw Object.assign(new Error("opencode unreachable"), { retryable: true });
    });

    const deps = {
      repoService: {},
      harnessRegistry: createTestHarnessRegistry([
        createTestHarnessRecord("opencode", {
          provider: {
            capabilities: () => ["SessionReattach"],
            reattach,
          },
        }),
      ]),
      eventBus: { emit: () => {} },
      fileService: checkpointFileService,
      workspaceSessionService: { getWorkspaceBySessionId: async () => null },
      sessionQueueEntriesService: {
        recordSubmissionMessages: async () => {},
        listDispatchStarted: async () => [],
        remove: async () => {},
      },
      sessionService: {
        store,
        get: async () => staleSession,
        update: async () => staleSession,
        listActive: async () => [staleSession],
        transitionStatus,
      },
      db: {},
    } as unknown as Parameters<typeof resolveOrphanedSessions>[0];

    const recovery = resolveOrphanedSessions(deps, controller.signal);
    await Promise.race([
      recovery,
      Bun.sleep(3_000).then(() => {
        throw new Error("Recovery did not stop after aborting an in-flight reattach");
      }),
    ]);

    expect(reattach).toHaveBeenCalledTimes(4);
    expect(providerSignal).toBe(controller.signal);
    expect(controller.signal.aborted).toBe(true);
    expect(transitionStatus).not.toHaveBeenCalled();

    lateReattach.resolve({ done: new Promise(() => {}), stop: stopLateSession });
    await Bun.sleep(0);
    expect(stopLateSession).toHaveBeenCalledTimes(1);
  });

  test("retries a transient reattach from a process-mode harness", async () => {
    const root = mkdtempSync(join(tmpdir(), "pstdio-worker-reattach-"));
    const entryPath = join(root, "extension.ts");
    let worker: Awaited<ReturnType<typeof startBackendWorker>> | undefined;
    let registry: ReturnType<typeof createTestHarnessRegistry> | undefined;
    const store = createTrackedSessionStore();
    const staleSession = {
      id: "session-worker-reattach",
      agent: OPENCODE_ID,
      agent_session_id: "worker-session",
      cwd: root,
      project_id: "p1",
      status: "in_progress",
    };
    const transitionStatus = mock(async () => ({ ...staleSession, status: "disconnected" }));
    try {
      writeFileSync(
        entryPath,
        `let attempts = 0;
        export default { reattach() {
          if (++attempts === 1) throw Object.assign(new Error("provider is still starting"), { retryable: true });
          const { promise: done, resolve } = Promise.withResolvers();
          return { done, stop: () => resolve({ status: "completed" }) };
        } };`,
      );
      const active = await startBackendWorker({
        command: backendWorkerCommand(),
        env: createExtensionProcessEnvironment(),
        entryPath,
      });
      worker = active;
      const { reattach: handler } = active.definition as { reattach: { [HANDLER_MARKER]: string } };
      const reattach = mock(
        async () =>
          (await active.invoke({
            handlerId: handler[HANDLER_MARKER],
            context: {},
            surface: { kind: "object", members: {} },
            args: [],
          })) as HarnessSession,
      );
      registry = createTestHarnessRegistry([
        createTestHarnessRecord("opencode", { provider: { capabilities: () => ["SessionReattach"], reattach } }),
      ]);
      const deps = {
        harnessRegistry: registry,
        eventBus: { emit: () => {} },
        fileService: checkpointFileService,
        workspaceSessionService: { getWorkspaceBySessionId: async () => null },
        sessionQueueEntriesService: {
          listDispatchStarted: async () => [],
          remove: async () => {},
          recordSubmissionMessages: async () => {},
        },
        sessionService: {
          store,
          listActive: async () => [staleSession],
          get: async () => staleSession,
          update: async () => staleSession,
          transitionStatus,
        },
      } as unknown as Parameters<typeof resolveOrphanedSessions>[0];

      await resolveOrphanedSessions(deps);

      expect(reattach).toHaveBeenCalledTimes(2);
      expect(transitionStatus).not.toHaveBeenCalled();
      expect(store.get(staleSession.id)?.session).toBeDefined();
    } finally {
      try {
        const session = store.get(staleSession.id)?.session;
        await session?.stop();
        await session?.done;
      } finally {
        await registry?.dispose();
        await worker?.stop();
        rmSync(root, { recursive: true, force: true });
      }
    }
  });

  test("disconnects an orphan after a permanent reattach failure", async () => {
    const staleSession = {
      id: "session-reattach-gone",
      agent: OPENCODE_ID,
      agent_session_id: "oc-gone",
      cwd: "/work",
      project_id: "p1",
    };
    const transitionStatus = mock(async () => ({ ...staleSession, status: "disconnected" }));
    const removeQueueEntry = mock(async (_position: number) => {});
    const listDispatchStarted = mock(async (id: string) => [
      { session_id: id, queue_position: 3 },
      { session_id: id, queue_position: 4, sender_json: { runStartedAt: "previous" } },
    ]);
    const controller = new AbortController();
    const reattach = mock(() => {
      if (reattach.mock.calls.length === 2) controller.abort();
      throw new Error("provider session not found");
    });

    const deps = {
      harnessRegistry: createTestHarnessRegistry([
        createTestHarnessRecord("opencode", {
          provider: { capabilities: () => ["SessionReattach"], reattach },
        }),
      ]),
      eventBus: { emit: () => {} },
      fileService: checkpointFileService,
      workspaceSessionService: { getWorkspaceBySessionId: async () => null },
      sessionQueueEntriesService: {
        recordSubmissionMessages: async () => {},
        listDispatchStarted,
        remove: removeQueueEntry,
      },
      sessionService: {
        store: createTrackedSessionStore(),
        get: async () => staleSession,
        update: async () => staleSession,
        listActive: async () => [staleSession],
        transitionStatus,
      },
    } as unknown as Parameters<typeof resolveOrphanedSessions>[0];

    await resolveOrphanedSessions(deps, controller.signal);

    expect(reattach).toHaveBeenCalledTimes(1);
    expect(listDispatchStarted.mock.calls).toEqual([[staleSession.id], [staleSession.id]]);
    expect(removeQueueEntry.mock.calls).toEqual([[3]]);
    expect(transitionStatus).toHaveBeenCalledWith(staleSession.id, "disconnected", expect.anything());
  });
});

describe("resolveOrphanedSessions waiting sessions", () => {
  test("sweeps a session left waiting on a question", async () => {
    const handle = await createTestApp({ harnessRegistry: createTestHarnessRegistry([]) });
    try {
      const project = await handle.deps.projectService.create({ name: "Waiting orphan" });
      const session = await handle.deps.sessionService.create({
        project_id: project.id,
        title: "Waiting",
        agent: FAKE_ID,
      });
      await handle.deps.sessionService.transitionStatus(session.id, "awaiting_input");

      await resolveOrphanedSessions(handle.deps);

      expect((await handle.deps.sessionService.get(session.id))?.status).toBe("disconnected");
    } finally {
      await handle.close();
    }
  });
});

describe("resolveOrphanedSessions message lookup", () => {
  test("message lookup failure does not imply failed", async () => {
    const staleSession = {
      id: "session-fetch-error",
      agent: FAKE_ID,
      agent_session_id: "agent-session-fetch-error",
      project_id: null,
    };
    const transitionStatus = mock(async () => ({ ...staleSession, status: "disconnected" }));

    const deps = {
      repoService: {},
      harnessRegistry: createTestHarnessRegistry([
        createTestHarnessRecord("fake", {
          provider: {
            getMessages: () => {
              throw new Error("agent unavailable");
            },
          },
        }),
      ]),
      eventBus: { emit: () => {} },
      fileService: checkpointFileService,
      workspaceSessionService: { getWorkspaceBySessionId: async () => null },
      sessionService: {
        store: { get: () => undefined },
        listActive: async () => [staleSession],
        transitionStatus,
      },
      db: {},
    } as unknown as Parameters<typeof resolveOrphanedSessions>[0];

    await resolveOrphanedSessions(deps);

    expect(transitionStatus).toHaveBeenCalledWith(staleSession.id, "disconnected", expect.anything());
  });
});

describe("resolveOrphanedSessions hooks", () => {
  // PS-63 regression: the orphan-recovery startup sweep is a secondary
  // status-transition path. It must fire onSessionStatusChanged so any hook
  // listening for `in_progress -> disconnected` (post-session-fail style
  // automation) runs — exactly the gap PS-59 + this ticket close.
  test("fires onSessionStatusChanged when transitioning an orphan to disconnected", async () => {
    const staleSession = {
      id: "session-orphan-hook",
      agent: null,
      agent_session_id: null,
      project_id: "project-orphan",
      status: "in_progress",
      original_session_id: null,
    };
    const updateStatus = mock(async (id: string, status: string) => ({ ...staleSession, id, status }));
    const sessionsDb = {
      get: mock(async () => staleSession),
      list: mock(async () => []),
      listActive: mock(async () => [staleSession]),
      updateStatus,
      create: mock(async () => null),
      update: mock(async () => null),
      archive: mock(async () => null),
      cancelQueued: mock(async () => null),
    } as unknown as Parameters<typeof createSessionService>[0]["sessionsDb"];

    const onSessionStatusChanged = mock(() => {});
    const sessionService = createSessionService({
      sessionsDb,
      eventBus: { emit: () => {} } as unknown as Parameters<typeof createSessionService>[0]["eventBus"],
      onSessionStatusChanged,
    });

    const deps = {
      repoService: {},
      harnessRegistry: createTestHarnessRegistry([]),
      eventBus: { emit: () => {} },
      fileService: checkpointFileService,
      workspaceSessionService: { getWorkspaceBySessionId: async () => null },
      sessionService,
      db: {},
    } as unknown as Parameters<typeof resolveOrphanedSessions>[0];

    await resolveOrphanedSessions(deps);

    expect(onSessionStatusChanged).toHaveBeenCalledWith({
      id: "session-orphan-hook",
      project_id: "project-orphan",
      status: "disconnected",
      original_session_id: null,
    });
  });
});

describe("resolveOrphanedSessions readiness gate", () => {
  test("refuses to reattach an orphan whose workspace failed to provision", async () => {
    const staleSession = {
      id: "session-unready",
      agent: OPENCODE_ID,
      agent_session_id: "oc-unready",
      cwd: "/work",
      project_id: "p1",
    };
    const reattach = mock(
      (_ctx: unknown, _input: unknown): HarnessSession => ({
        agentSessionId: "oc-unready",
        done: new Promise(() => {}),
        stop: () => {},
        timeoutStrategy: "provider",
      }),
    );
    const transitionStatus = mock(async () => ({ ...staleSession, status: "disconnected" }));
    const store = createTrackedSessionStore();

    const deps = {
      repoService: {},
      harnessRegistry: createTestHarnessRegistry([
        createTestHarnessRecord("opencode", {
          provider: { capabilities: () => ["SessionReattach"], reattach },
        }),
      ]),
      eventBus: { emit: () => {} },
      fileService: checkpointFileService,
      // A failed provision must block reattach on startup too, not boot the harness into the
      // half-synced skill tree — the same gate every other entrypoint enforces.
      workspaceSessionService: {
        getWorkspaceBySessionId: async () => ({ id: "w1", initializing: false, setup_error: "skill sync failed" }),
      },
      sessionQueueEntriesService: {
        listDispatchStarted: async () => [],
        remove: async () => {},
        recordSubmissionMessages: async () => {},
      },
      sessionService: {
        store,
        get: async () => staleSession,
        update: async () => staleSession,
        listActive: async () => [staleSession],
        transitionStatus,
      },
      db: {},
    } as unknown as Parameters<typeof resolveOrphanedSessions>[0];

    await resolveOrphanedSessions(deps);

    expect(reattach).not.toHaveBeenCalled();
    expect(transitionStatus).toHaveBeenCalledWith("session-unready", "disconnected", expect.anything());
  });
});
