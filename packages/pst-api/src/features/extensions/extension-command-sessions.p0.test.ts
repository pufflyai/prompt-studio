import { afterAll, describe, expect, mock, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createProjectWork } from "../../services/project-work";
import { createTestCommandEnvironment } from "../../test-utils/create-test-command-environment";
import { expectRejection } from "../../test-utils/expect-rejection";
import { createSessionQueueLifecycle } from "../sessions/session-queue-lifecycle";
import { createTrackedSessionStore } from "../sessions/session-store.test-utils";

const makeEnabledSources = () => [
  {
    instance: {
      id: "instance-1",
      namespace: "lab",
    },
    installedSource: {
      id: "source-1",
      extension_id: "pstdio.extension-lab",
      source_path: "/fake/extension-lab",
    },
  },
];

const projectContext = { id: "project-1", name: "Project One", shorthand: "PO" };

const makeStorageService = () => ({
  getKv: async () => null,
  setKv: async () => {},
  deleteKv: async () => {},
  getCollectionItem: async () => null,
  listCollection: async () => [],
  setCollectionItem: async () => {},
  deleteCollectionItem: async () => {},
});

const attachmentRoot = mkdtempSync(join(tmpdir(), "command-attachments-"));
afterAll(() => rmSync(attachmentRoot, { recursive: true, force: true }));
const sessionAttachmentFile = (name: string) => {
  const storagePath = join(attachmentRoot, name);
  writeFileSync(storagePath, "Attachment content");
  return {
    id: "file-1",
    project_id: "project-1",
    file_name: name,
    file_kind: "session_attachment",
    storage_path: storagePath,
    mime_type: "text/plain",
    size_bytes: 24,
    hash: null,
    created_at: "2026-06-17T00:00:00.000Z",
    updated_at: "2026-06-17T00:00:00.000Z",
  };
};

interface StartedHarness {
  start: ReturnType<typeof mock>;
  params?: Record<string, unknown>;
  defaults?: Record<string, unknown>;
}
// Session-creation deps around one fake harness; `defaults` are the project's stored harness params.
const createSessionEnvironment = (
  harness: StartedHarness,
  dispatchEntries: unknown[] = [],
  signal?: AbortSignal,
  services: {
    cancel?: (sessionId: string) => Promise<void>;
    createActivity?: () => Promise<unknown>;
    link?: (workspaceId: string, sessionId: string) => Promise<void>;
    removeQueueEntry?: () => Promise<void>;
    transitionStatus?: ReturnType<typeof mock>;
  } = {},
) => {
  const workspace = {
    id: "workspace",
    project_id: "project-1",
    execution_kind: "local",
    root_path: process.cwd(),
    provider_state: "ready",
  };
  const environment = createTestCommandEnvironment(
    {
      extensionStorageService: makeStorageService(),
      sessionQueueLifecycle: createSessionQueueLifecycle(),
      preferencesDBService: {
        get: async () => (harness.defaults ? { value: { value: harness.defaults } } : null),
      },
      workspaceService: {
        getDefault: async () => workspace,
        get: async () => workspace,
        getByShorthand: async () => null,
      },
      workspaceSessionService: {
        link: services.link ?? (async () => {}),
        getWorkspaceBySessionId: async () => workspace,
      },
      projectService: {
        work: createProjectWork(),
        get: async () => ({ id: "project-1", default_agent_id: null, default_agent_model: null }),
      },
      fileService: {
        get: async () => sessionAttachmentFile("extension-create.txt"),
      },
      harnessRegistry: {
        get: async () => ({ start: harness.start, listModels: () => [], params: harness.params }),
        list: async () => [{ id: "fake-agent" }],
      },
      settingsService: {
        get: async () => ({}),
      },
      sessionQueueEntriesService: {
        createDispatchStarted: async (input: unknown) => {
          dispatchEntries.push(input);
          return { queue_position: 1 };
        },
        remove: services.removeQueueEntry ?? (async () => {}),
      },
      sessionService: {
        cancel: services.cancel ?? (async () => {}),
        createQueuedWithEntry: async (input: Record<string, unknown>) => {
          dispatchEntries.push(input);
          return {
            id: "session-1",
            project_id: input.project_id,
            title: input.title,
            status: "queued",
            agent: input.agent,
            last_selected_model: input.last_selected_model ?? null,
            cwd: input.cwd ?? null,
          };
        },
        create: async (input: Record<string, unknown>) => ({
          id: "session-1",
          project_id: input.project_id,
          title: input.title,
          status: "in_progress",
          agent: input.agent,
          last_selected_model: input.last_selected_model ?? null,
          cwd: input.cwd ?? null,
        }),
        update: async () => null,
        get: async () => ({ id: "session-1", project_id: "project-1", status: "in_progress", agent: "fake-agent" }),
        transitionStatus: services.transitionStatus ?? (async () => null),
        store: createTrackedSessionStore(),
      },
      eventBus: { emit: () => {} },
      activityEventsService: { create: services.createActivity ?? (async () => ({})) },
    } as never,
    makeEnabledSources() as never,
    {
      extensionId: "pstdio.extension-lab",
      name: "extension-lab",
      project: projectContext,
      projectId: "project-1",
    },
  );
  return signal ? environment.withScope!({ signal, register: () => {}, close: async () => {} }) : environment;
};
const startedHarness = () =>
  mock((_input: unknown) => ({
    agentSessionId: "agent-session-1",
    done: new Promise(() => {}),
    stop: () => {},
  }));
const firstStart = async (start: ReturnType<typeof mock>) => {
  for (let attempt = 0; attempt < 20 && start.mock.calls.length === 0; attempt += 1) {
    await Bun.sleep(0);
  }
  return start.mock.calls[0]?.[0];
};

describe("createCommandEnvironment sessions attachments", () => {
  test("returns a persisted session while the harness is still starting", async () => {
    const pending = Promise.withResolvers<ReturnType<ReturnType<typeof startedHarness>>>();
    const start = mock(() => pending.promise);
    const dispatchEntries: unknown[] = [];
    const link = mock(async () => {});
    const createActivity = mock(async () => ({}));
    const controller = new AbortController();
    const removed = Promise.withResolvers<void>();
    const stop = mock(() => {});
    const env = createSessionEnvironment({ start }, dispatchEntries, controller.signal, {
      removeQueueEntry: async () => removed.resolve(),
      link,
      createActivity,
    });
    let created = false;
    const creating = env.sessions.create({ title: "Implement ticket", prompt: "Implement" }).then((session) => {
      created = true;
      return session;
    });
    await firstStart(start);
    try {
      expect(start).toHaveBeenCalledTimes(1);
      expect(dispatchEntries).toEqual([expect.objectContaining({ prompt: "Implement", request_kind: "start" })]);
      expect(created).toBe(true);
      expect(link).toHaveBeenCalledTimes(1);
      expect(createActivity).toHaveBeenCalledTimes(1);
    } finally {
      controller.abort();
      pending.resolve({ ...startedHarness()({}), stop });
      await creating;
    }
    await removed.promise;
    expect(stop).not.toHaveBeenCalled();
    expect(start).toHaveBeenCalledTimes(1);
  });

  test("a started session stays running when its saved start request cannot be removed", async () => {
    const start = startedHarness();
    const transitionStatus = mock(async () => null);
    const removed = Promise.withResolvers<void>();
    let removals = 0;
    const env = createSessionEnvironment({ start }, [], new AbortController().signal, {
      removeQueueEntry: async () => {
        removals += 1;
        removed.resolve();
        if (removals === 1) throw new Error("Queue storage is briefly unavailable");
      },
      transitionStatus,
    });

    await env.sessions.create({ title: "Implement ticket", prompt: "Implement" });
    await removed.promise;
    await Bun.sleep(10);

    expect(start).toHaveBeenCalledTimes(1);
    expect(transitionStatus).not.toHaveBeenCalledWith("session-1", "failed", expect.anything());
  });

  test("an extension activity write failure leaves the admitted session running", async () => {
    const start = startedHarness();
    const transitionStatus = mock(async () => null);
    const dispatchEntries: unknown[] = [];
    const env = createSessionEnvironment({ start }, dispatchEntries, undefined, {
      createActivity: async () => {
        throw new Error("Activity storage is unavailable");
      },
      transitionStatus,
    });

    await expectRejection(env.sessions.create({ title: "Keep running", prompt: "Continue" })).toThrow(
      "Activity storage is unavailable",
    );

    expect(await firstStart(start)).toBeDefined();
    expect(dispatchEntries).toEqual([expect.objectContaining({ prompt: "Continue", request_kind: "start" })]);
    expect(transitionStatus).not.toHaveBeenCalledWith("session-1", "failed", expect.anything());
  });

  test("an extension session starts immediately and records its workspace once", async () => {
    const start = startedHarness();
    const dispatchEntries: unknown[] = [];
    const link = mock(async () => {});
    const createActivity = mock(async () => ({}));
    const env = createSessionEnvironment({ start }, dispatchEntries, undefined, {
      link,
      createActivity,
    });

    const session = await env.sessions.create({ title: "Start", prompt: "Work" });

    expect(session.status).toBe("in_progress");
    await firstStart(start);
    expect(start).toHaveBeenCalledTimes(1);
    expect(dispatchEntries).toEqual([expect.objectContaining({ prompt: "Work", request_kind: "start" })]);
    expect(link).toHaveBeenCalledTimes(1);
    expect(createActivity).toHaveBeenCalledTimes(1);
  });

  test("cancelling an extension command during workspace linking prevents dispatch", async () => {
    const controller = new AbortController();
    const start = startedHarness();
    const cancel = mock(async () => {});
    const createActivity = mock(async () => ({}));
    const env = createSessionEnvironment({ start }, [], controller.signal, {
      cancel,
      createActivity,
      link: async () => controller.abort(new Error("Invocation cancelled")),
    });

    await expectRejection(env.sessions.create({ title: "Cancelled", prompt: "Do not start" })).toThrow(
      "Invocation cancelled",
    );

    expect(cancel).toHaveBeenCalledWith("session-1");
    expect(start).not.toHaveBeenCalled();
    expect(createActivity).not.toHaveBeenCalled();
  });

  test("forwards attachment refs from extension-created sessions", async () => {
    const dispatchEntries: unknown[] = [];
    const start = startedHarness();
    const env = createSessionEnvironment({ start }, dispatchEntries);

    await env.sessions.create({
      title: "Extension attachment session",
      prompt: "Use extension attachment",
      attachments: [{ file_id: "file-1" }],
    });

    expect(dispatchEntries[0]).toMatchObject({
      session_id: "session-1",
      request_kind: "start",
      attachments_json: [{ file_id: "file-1" }],
    });
    expect(await firstStart(start)).toMatchObject({
      attachments: [expect.objectContaining({ fileId: "file-1", fileName: "extension-create.txt" })],
    });
  });

  test("starts extension-created sessions with the chosen model options over the project defaults", async () => {
    const start = startedHarness();
    const effort = {
      type: "select",
      defaultValue: "medium",
      options: ["low", "medium", "high"].map((value) => ({ label: value, value })),
    };
    const env = createSessionEnvironment({
      start,
      params: { effort, fast: { type: "boolean", defaultValue: false } },
      defaults: { fast: true },
    });

    await env.sessions.create({
      title: "Research",
      prompt: "Research",
      harness: { harnessId: "fake-agent", params: { effort: "high" } },
    });

    expect(await firstStart(start)).toMatchObject({ params: { effort: "high", fast: true } });
  });

  test("rejects model options the harness does not declare", async () => {
    const env = createSessionEnvironment({ start: startedHarness(), params: {} });
    await expectRejection(
      env.sessions.create({ title: "Research", harness: { harnessId: "fake-agent", params: { effort: "high" } } }),
    ).toThrow();
  });

  test("forwards attachment refs from extension follow-ups", async () => {
    const inserted: unknown[] = [];
    const session = {
      id: "session-1",
      project_id: "project-1",
      status: "in_progress",
      agent: "fake",
      agent_session_id: "agent-session-1",
      cwd: "/repo",
      last_selected_model: null,
    };
    const env = createTestCommandEnvironment(
      {
        extensionStorageService: makeStorageService(),
        preferencesDBService: { get: async () => null },
        harnessRegistry: { get: async () => ({ listModels: async () => [], params: {} }) },
        fileService: {
          get: async () => sessionAttachmentFile("extension-follow-up.txt"),
        },
        sessionService: {
          get: async () => session,
          insertEntryForActive: async (input: unknown) => {
            inserted.push(input);
            return { queue_position: 1 };
          },
          store: { get: () => null },
        },
      } as never,
      makeEnabledSources() as never,
      {
        extensionId: "pstdio.extension-lab",
        name: "extension-lab",
        project: projectContext,
        projectId: "project-1",
      },
    );

    await env.sessions.followup({
      sessionId: "session-1",
      prompt: "continue",
      attachments: [{ file_id: "file-1" }],
    });

    expect(inserted[0]).toMatchObject({
      id: "session-1",
      prompt: "continue",
      request_kind: "follow_up",
      attachments_json: [{ file_id: "file-1" }],
    });
  });
});
