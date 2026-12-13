import { expect, test } from "bun:test";
import type { HarnessExit, HarnessStartInput } from "pstdio-api-contracts";
import { createTestApp } from "../../test-utils/create-test-app";
import { createTestHarnessRecord, createTestHarnessRegistry, testHarnessId } from "../harnesses/test-harness-registry";
import { dispatchQueuedEntry } from "../sessions/session-queue-dispatch";

test("durable dispatch gives only its exact active request a credential", async () => {
  const started = Promise.withResolvers<HarnessStartInput>();
  const finish = Promise.withResolvers<HarnessExit>();
  const app = await createTestApp({
    harnessRegistry: createTestHarnessRegistry([
      createTestHarnessRecord("delegated", {
        provider: {
          start: (_ctx, input) => {
            started.resolve(input);
            return {
              agentSessionId: "native",
              done: finish.promise,
              stop: () => finish.resolve({ status: "cancelled" }),
            };
          },
        },
      }),
    ]),
  });
  try {
    const project = await app.deps.projectService.create({ name: "Delegated request" });
    const session = await app.deps.sessionService.createQueuedWithEntry(
      {
        project_id: project.id,
        title: "Task",
        agent: testHarnessId("delegated"),
        prompt: "Task",
        request_kind: "start",
      },
      { emitStartedHook: false },
    );
    const [queued] = await app.deps.sessionQueueEntriesService.listPendingBySession(session.id);
    const dispatch = await dispatchQueuedEntry(app.deps, (await app.deps.sessionService.get(session.id))!, queued);
    await dispatch?.settled;
    const input = await started.promise;
    expect(input.invocationToken).toBeString();
    const verify = (projectId = project.id) => app.deps.invocationAuthority.verify(input.invocationToken!, projectId);
    expect(await verify()).toMatchObject({
      subject: { kind: "session-request", sessionId: session.id, requestId: `${session.id}:${queued.queue_position}` },
    });
    expect(await verify("another-project")).toBeNull();
    finish.resolve({ status: "completed" });
    for (
      let attempt = 0;
      attempt < 100 && (await app.deps.sessionService.get(session.id))?.status !== "completed";
      attempt++
    )
      await Bun.sleep(10);
    expect((await app.deps.sessionService.get(session.id))?.status).toBe("completed");
    expect(await verify()).toBeNull();
  } finally {
    finish.resolve({ status: "cancelled" });
    await app.close();
  }
});
