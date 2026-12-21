import { afterEach, describe, expect, mock } from "bun:test";
import type { HarnessExit, HarnessSession, HarnessStartInput } from "pst-api-contracts";
import type { HarnessContext } from "pst-api-contracts/extension-kernel";
import { folderProjectInput } from "../../test-utils/folder-project-input";
import { testProjectHome } from "../../test-utils/test-project-home";
import { createTestHarnessRecord, createTestHarnessRegistry, testHarnessId } from "../harnesses/test-harness-registry";

const FAKE_ID = testHarnessId("fake");

const pendingSession = (): HarnessSession => {
  const exit = Promise.withResolvers<HarnessExit>();

  return {
    agentSessionId: `agent-${crypto.randomUUID()}`,
    done: exit.promise,
    stop: () => exit.resolve({ status: "cancelled" }),
  };
};

const startSession = mock((_ctx: HarnessContext, _input: { prompt: string }) => pendingSession());
const resumeSession = mock((_ctx: HarnessContext, _input: { prompt: string }) => pendingSession());

const createRegistry = () =>
  createTestHarnessRegistry([
    createTestHarnessRecord("fake", {
      provider: { start: startSession, resume: resumeSession, getMessages: () => [] },
    }),
  ]);

const createBlockedRegistry = (delayAfterGets: number) => {
  const registry = createRegistry();
  const resolution = Promise.withResolvers<void>();
  let getCount = 0;

  return {
    ...registry,
    dispose: async () => {
      // A stopped host releases a pending harness lookup before waiting for dispatches.
      const closing = registry.dispose();
      resolution.resolve();
      await closing;
    },
    get: async (...args: Parameters<typeof registry.get>) => {
      const shouldDelay = getCount >= delayAfterGets;
      getCount += 1;

      if (shouldDelay) {
        await resolution.promise;
      }
      return registry.get(...args);
    },
  };
};

afterEach(() => {
  startSession.mockClear();
  resumeSession.mockClear();
});

describe("session scheduler startup recovery", () => {
  for (const withAttachments of [false, true]) {
    testProjectHome(
      `recovers a dispatched start before transcript persistence (attachments=${withAttachments})`,
      async ({ open }) => {
        const firstApp = await open({
          harnessRegistry: createBlockedRegistry(3),
        });
        let projectId = "";
        let attachmentId = "";

        try {
          await firstApp.startupSettled;
          const projectRes = await firstApp.app.request("/v1/projects", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(folderProjectInput({ name: "Direct Attachment Recovery Project" })),
          });
          expect(projectRes.status).toBe(201);
          const project = await projectRes.json();
          projectId = project.id;

          const uploadRes = await firstApp.app.request(`/v1/projects/${project.id}/session-attachments`, {
            method: "POST",
            headers: {
              "content-type": "text/plain",
              "x-file-name": encodeURIComponent("recover-direct.txt"),
            },
            body: "recover direct context",
          });
          expect(uploadRes.status).toBe(201);
          const attachment = (await uploadRes.json()) as { file_id: string };
          attachmentId = attachment.file_id;

          const createRes = await firstApp.app.request("/v1/sessions", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              project_id: project.id,
              title: "Recovered direct attachment",
              prompt: "recover direct prompt",
              model: "kept-model",
              agent: FAKE_ID,
              ...(withAttachments ? { attachments: [{ file_id: attachment.file_id }] } : {}),
            }),
          });
          expect(createRes.status).toBe(201);
          expect(startSession).not.toHaveBeenCalled();
        } finally {
          await firstApp.close();
        }

        expect(startSession).not.toHaveBeenCalled();
        const recoveredApp = await open({ harnessRegistry: createRegistry() });

        try {
          await recoveredApp.startupSettled;
          for (let attempt = 0; attempt < 20; attempt += 1) {
            if (startSession.mock.calls.length > 0) break;
            await Bun.sleep(25);
          }

          expect(startSession).toHaveBeenCalledTimes(1);
          const [ctx, input] = startSession.mock.calls[0] ?? [];
          expect(ctx?.projectId).toBe(projectId);
          expect(input?.prompt).toBe("recover direct prompt");
          expect((input as HarnessStartInput | undefined)?.model).toBe("kept-model");
          if (withAttachments)
            expect((input as HarnessStartInput | undefined)?.attachments?.[0]?.fileId).toBe(attachmentId);
        } finally {
          await recoveredApp.close();
        }
      },
    );
  }

  testProjectHome("dispatches persisted queued runtime work with the original prompt", async ({ open }) => {
    const firstApp = await open({ harnessRegistry: createRegistry() });
    let projectId = "";

    try {
      await firstApp.startupSettled;
      const projectRes = await firstApp.app.request("/v1/projects", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(folderProjectInput({ name: "Queue Recovery Project" })),
      });
      expect(projectRes.status).toBe(201);
      const project = await projectRes.json();
      projectId = project.id;

      const queued = await firstApp.deps.sessionService.createQueuedWithEntry(
        {
          project_id: project.id,
          title: "Recovered queued session",
          agent: FAKE_ID,
          prompt: "recover this prompt",
          request_kind: "start",
        },
        { emitStartedHook: false },
      );

      expect(queued.status).toBe("queued");
      expect(await firstApp.deps.sessionQueueEntriesService.listPending()).toHaveLength(1);
    } finally {
      await firstApp.close();
    }

    startSession.mockClear();
    const recoveredApp = await open({ harnessRegistry: createRegistry() });

    try {
      await recoveredApp.startupSettled;
      for (let attempt = 0; attempt < 20; attempt += 1) {
        if (startSession.mock.calls.length > 0) break;
        await Bun.sleep(25);
      }

      expect(startSession).toHaveBeenCalledTimes(1);
      const [ctx, input] = startSession.mock.calls[0] ?? [];
      expect(ctx?.projectId).toBe(projectId);
      expect(input).toMatchObject({ prompt: "recover this prompt" });
      expect(await recoveredApp.deps.sessionQueueEntriesService.listPending()).toEqual([]);
    } finally {
      await recoveredApp.close();
    }
  });

  testProjectHome("requeues and dispatches pending follow-ups for orphaned active sessions", async ({ open, root }) => {
    const firstApp = await open({ harnessRegistry: createRegistry() });
    let sessionId = "";

    try {
      await firstApp.startupSettled;
      const projectRes = await firstApp.app.request("/v1/projects", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(folderProjectInput({ name: "Active Follow-up Recovery Project" })),
      });
      expect(projectRes.status).toBe(201);
      const project = await projectRes.json();

      const active = await firstApp.deps.sessionService.create({
        project_id: project.id,
        title: "Recovered active follow-up session",
        agent: FAKE_ID,
        cwd: root,
      });
      sessionId = active.id;
      await firstApp.deps.sessionService.update(active.id, { agent_session_id: "agent-session-recovered-active" });

      const followUpRes = await firstApp.app.request(`/v1/sessions/${active.id}/follow-up`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ prompt: "recover active follow-up" }),
      });
      expect(followUpRes.status).toBe(200);
      expect(await firstApp.deps.sessionQueueEntriesService.listPendingBySession(active.id)).toHaveLength(1);
    } finally {
      await firstApp.close();
    }

    const recoveredApp = await open({ harnessRegistry: createRegistry() });

    try {
      await recoveredApp.startupSettled;
      for (let attempt = 0; attempt < 40; attempt += 1) {
        if (resumeSession.mock.calls.length > 0) break;
        await Bun.sleep(25);
      }

      expect(resumeSession).toHaveBeenCalledTimes(1);
      const [, input] = resumeSession.mock.calls[0] ?? [];
      expect(input).toMatchObject({ prompt: "recover active follow-up" });
      expect(await recoveredApp.deps.sessionService.get(sessionId)).toMatchObject({ status: "in_progress" });
      expect(await recoveredApp.deps.sessionQueueEntriesService.listPendingBySession(sessionId)).toEqual([]);
    } finally {
      await recoveredApp.close();
    }
  });
});
