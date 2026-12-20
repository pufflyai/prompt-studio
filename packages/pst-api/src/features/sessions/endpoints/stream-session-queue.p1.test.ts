import { expect } from "bun:test";
import type { openTestApp } from "../../../test-utils/create-test-app";
import { openSessionStreamConnection } from "../../../test-utils/session-stream";
import { testWithApp } from "../../../test-utils/test-with-app";
import { inertSessionChannelHooks } from "../session-store.test-utils";

type QueuedMessagesEvent = { messages: { id: string }[] };

const openQueueStream = async (handle: Awaited<ReturnType<typeof openTestApp>>, live: boolean) => {
  const project = await handle.deps.projectService.create({ name: "Queue changes" });
  const session = await handle.deps.sessionService.create({ project_id: project.id, title: "Busy", agent: "test" });
  await handle.deps.sessionService.transitionStatus(session.id, "in_progress");
  const entry = live ? handle.deps.sessionService.store.create(session.id, inertSessionChannelHooks) : undefined;
  const connection = await openSessionStreamConnection(handle.app);
  await connection.subscribe("queue", session.id);
  const next = async () => {
    while (true) {
      const event = await connection.next();
      if (!event) throw new Error("The session stream closed");
      if (event.event !== "heartbeat") return { event: event.event, data: JSON.parse(event.data).data };
    }
  };
  return {
    queue: handle.deps.sessionQueueEntriesService,
    sessionId: session.id,
    stop: async () => {
      await handle.deps.sessionService.cancel(session.id);
      handle.deps.sessionService.store.remove(session.id, entry);
    },
    next,
    nextQueue: async () => {
      while (true) {
        const event = await next();
        if (event.event === "queued_messages") return event.data as QueuedMessagesEvent;
      }
    },
    close: async () => {
      await connection.close();
      (await entry?.conversationReady)?.close();
      await handle.close();
    },
  };
};

for (const [label, live] of [
  ["while it waits for a run", false],
  ["during a live run", true],
] as const) {
  testWithApp(`the session stream publishes each queue change ${label}`, async (openApp) => {
    const stream = await openQueueStream(await openApp(), live);
    try {
      expect((await stream.next()).event).toBe("ready");
      if (live) expect((await stream.nextQueue()).messages).toEqual([]);
      const saved = await stream.queue.create({
        session_id: stream.sessionId,
        request_kind: "follow_up",
        prompt: "Wait",
      });
      const queuedId = `queued-prompt-${stream.sessionId}-${saved.queue_position}`;
      expect((await stream.nextQueue()).messages.map((message) => message.id)).toEqual([queuedId]);
      await stream.queue.removePending(saved.queue_position, saved.revision);
      expect((await stream.nextQueue()).messages).toEqual([]);
    } finally {
      await stream.close();
    }
  });
}

testWithApp("a stopped live stream ends while its saved follow-ups remain available", async (openApp) => {
  const stream = await openQueueStream(await openApp(), true);
  try {
    expect((await stream.next()).event).toBe("ready");
    await stream.nextQueue();
    const saved = await stream.queue.create({
      session_id: stream.sessionId,
      request_kind: "follow_up",
      prompt: "Keep for later",
    });
    expect((await stream.nextQueue()).messages).toHaveLength(1);
    await stream.stop();
    expect(await stream.queue.get(saved.queue_position)).toEqual(saved);
    let event = await stream.next();
    while (event.event !== "end") event = await stream.next();
    expect(event.data).toEqual({ status: "cancelled" });
  } finally {
    await stream.close();
  }
});
