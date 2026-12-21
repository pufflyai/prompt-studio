import { expect } from "bun:test";
import { testWithApp } from "../../test-utils/test-with-app";
import { prepareOrphanedSessionRecovery } from "./startup";

testWithApp("prepared orphan recovery preserves a dispatch claim returned to the queue", async (open) => {
  const handle = await open();
  try {
    await handle.startupSettled;
    const sessions = handle.deps.sessionService;
    const project = await handle.deps.projectService.create({ name: "Recovered queued work" });
    const session = await sessions.createQueuedWithEntry({
      project_id: project.id,
      title: "Pending",
      agent: "disabled",
      prompt: "Keep this work",
      request_kind: "start",
    });
    const queue = handle.deps.sessionQueueEntriesService;
    const [entry] = await queue.listPendingBySession(session.id);
    const claimed = await sessions.claimQueuedForDispatch(session.id, entry!.queue_position);
    const recovery = await prepareOrphanedSessionRecovery({
      sessionService: sessions,
      harnessRegistry: { get: async () => null },
    } as never);
    // Startup defers draining until it has reconciled all claimed requests.
    await sessions.recoverQueuedDispatchClaim(session.id, entry!.queue_position, claimed!.last_request_started, {
      drainCapacity: false,
    });
    await recovery();
    expect((await sessions.get(session.id))!.status).toBe("queued");
    expect(await queue.listPendingBySession(session.id)).toHaveLength(1);
  } finally {
    await handle.close();
  }
});

testWithApp("prepared orphan recovery preserves a user stop during harness discovery", async (open) => {
  const handle = await open();
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  try {
    await handle.startupSettled;
    const sessions = handle.deps.sessionService;
    const project = await handle.deps.projectService.create({ name: "Stopped recovery" });
    const session = await sessions.create({ project_id: project.id, title: "Stopped", agent: "slow" });
    const recover = await prepareOrphanedSessionRecovery({
      sessionService: sessions,
      harnessRegistry: {
        get: async () => ({
          supportsReattach: true,
          capabilities: async () => {
            entered.resolve();
            await release.promise;
            return [];
          },
        }),
      },
    } as never);
    const recovering = recover();
    await entered.promise;
    await sessions.transitionStatus(session.id, "cancelled", { drainCapacity: false });
    release.resolve();
    await recovering;
    expect((await sessions.get(session.id))?.status).toBe("cancelled");
  } finally {
    release.resolve();
    await handle.close();
  }
});
