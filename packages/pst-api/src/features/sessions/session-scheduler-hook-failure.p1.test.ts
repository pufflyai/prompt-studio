import { afterEach, describe, expect, mock } from "bun:test";
import type { HarnessExit, HarnessSession } from "pst-api-contracts";
import { expectRejection } from "../../test-utils/expect-rejection";
import { folderProjectInput } from "../../test-utils/folder-project-input";
import { testWithApp } from "../../test-utils/test-with-app";
import { createTestHarnessRecord, createTestHarnessRegistry, testHarnessId } from "../harnesses/test-harness-registry";
import { createSessionScheduler } from "./session-scheduler";

const FAKE_ID = testHarnessId("fake");

const pendingSession = (): HarnessSession => ({
  agentSessionId: `agent-${crypto.randomUUID()}`,
  done: new Promise<HarnessExit>(() => {}),
  stop: () => {},
});

const startSession = mock((_ctx: unknown, _input: unknown) => pendingSession());

afterEach(() => {
  startSession.mockClear();
});

describe("session scheduler pre-start hook failures", () => {
  testWithApp("fails the created session without deadlocking the scheduler", async (open) => {
    const handle = await open({
      harnessRegistry: createTestHarnessRegistry([
        createTestHarnessRecord("fake", {
          provider: { start: startSession, resume: () => pendingSession(), getMessages: () => [] },
        }),
      ]),
    });

    try {
      const projectRes = await handle.app.request("/v1/projects", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(folderProjectInput({ name: "Scheduler Hook Failure Project" })),
      });
      expect(projectRes.status).toBe(201);
      const project = await projectRes.json();
      const scheduler = createSessionScheduler(handle.deps);

      await expectRejection(
        scheduler.createSession({
          projectId: project.id,
          title: "Hook failure",
          agentId: FAKE_ID,
          prompt: "fail before start",
          onCreated: async () => {
            throw new Error("link failed");
          },
        }),
      ).toThrow("link failed");

      expect(await handle.deps.sessionService.listByStatus("failed")).toHaveLength(1);

      const drained = await Promise.race([
        scheduler.drainQueue().then(() => "drained"),
        Bun.sleep(1_000).then(() => null),
      ]);

      expect(drained).toBe("drained");
      expect(startSession).not.toHaveBeenCalled();
    } finally {
      await handle.close();
    }
  });
});
