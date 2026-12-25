import { expect } from "bun:test";
import type { JsonPatch, SessionMessage } from "pst-api-contracts";
import { openSessionStream } from "../../../test-utils/session-stream";
import { testWithApp } from "../../../test-utils/test-with-app";
import { inertSessionChannelHooks } from "../session-store.test-utils";
import type { SessionEventSink } from "../session-stream-connections";
import { followSessionRuns } from "./follow-session-runs";
import { streamSession } from "./stream-session";

testWithApp("a resumed stream waits for its owner after the run status is published", async (open) => {
  const handle = await open();
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  try {
    const project = await handle.deps.projectService.create({ name: "Owner publication" });
    const session = await handle.deps.sessionService.create({
      project_id: project.id,
      title: "Resuming",
      agent: "test",
    });
    await handle.deps.sessionService.update(session.id, { agent_session_id: "existing-thread" });
    const response = await openSessionStream(handle.app, session.id);
    reader = response.body!.getReader();
    const decoder = new TextDecoder();
    let text = "";
    while (!text.includes("event: ready")) {
      const chunk = await reader.read();
      if (chunk.done) break;
      text += decoder.decode(chunk.value, { stream: true });
    }
    expect(text).not.toContain("event: end");
    const entry = handle.deps.sessionService.store.create(session.id, inertSessionChannelHooks);
    const conversation = await entry.conversationReady;
    conversation.push({
      op: "replace",
      path: "/messages",
      value: [{ id: "restored", role: "user", parts: [{ type: "text", text: "Earlier turn" }] }],
    });
    while (!text.includes('"restored"')) {
      const chunk = await reader.read();
      if (chunk.done) break;
      text += decoder.decode(chunk.value, { stream: true });
    }
    expect(text).toContain('"restored"');
    expect(text).not.toContain("event: end");
  } finally {
    await reader?.cancel();
    await handle.close();
  }
});

const patchSink = (signal: AbortSignal, receive: (patch: JsonPatch) => void): SessionEventSink => ({
  get aborted() {
    return signal.aborted;
  },
  onAbort: (wake) => (signal.aborted ? wake() : signal.addEventListener("abort", wake, { once: true })),
  offAbort: (wake) => signal.removeEventListener("abort", wake),
  async sleep() {},
  async write(event, value) {
    if (event === "patch") receive(value as JsonPatch);
  },
});

const finalReply: SessionMessage = {
  id: "final",
  role: "assistant",
  parts: [{ type: "text", text: "The run finished" }],
};

for (const outcome of ["finishes", "finishes before the next owner fails"]) {
  testWithApp(`the first snapshot is available when its owner ${outcome} while history is pending`, async (open) => {
    const handle = await open();
    const controller = new AbortController();
    const readStarted = Promise.withResolvers<void>();
    const releaseHistory = Promise.withResolvers<void>();
    const releaseRow = Promise.withResolvers<void>();
    const terminal = Promise.withResolvers<void>();
    const frames: JsonPatch[] = [];
    let running: Promise<void> | undefined;
    try {
      const { deps } = handle;
      const project = await deps.projectService.create({ name: "Quick owner" });
      const row = await deps.sessionService.create({ project_id: project.id, title: "Conversation", agent: "test" });
      const session = (await deps.sessionService.transitionStatus(row.id, "completed"))!;
      const service = deps.sessionService;
      const store = service.store;
      let holdRow = false;
      running = followSessionRuns(
        session.id,
        project.id,
        {
          ...deps,
          sessionService: {
            ...service,
            async get(id) {
              if (holdRow) await releaseRow.promise;
              return service.get(id);
            },
          },
        },
        patchSink(controller.signal, (patch) => {
          frames.push(patch);
          if (patch.path === "/session_status") terminal.resolve();
        }),
        async () => {
          readStarted.resolve();
          await releaseHistory.promise;
          return [];
        },
        async () => {
          throw new Error("The finished owner has already gone");
        },
      );
      await readStarted.promise;
      holdRow = true;
      const owner = store.create(session.id, inertSessionChannelHooks);
      const conversation = await owner.conversationReady;
      conversation.push({ op: "add", path: "/messages/0", value: finalReply });
      store.remove(session.id);
      if (outcome === "finishes before the next owner fails") {
        const replacement = store.create(session.id, inertSessionChannelHooks, async () => {
          throw new Error("The new harness could not start");
        });
        await expect(replacement.conversationReady).rejects.toThrow("The new harness could not start");
      }
      releaseRow.resolve();
      expect(await Promise.race([terminal.promise.then(() => "ready"), Bun.sleep(500).then(() => "stalled")])).toBe(
        "ready",
      );
      expect(frames).toMatchObject([
        { path: "/messages", value: [finalReply] },
        { path: "/session_status", value: { status: "completed" } },
      ]);
    } finally {
      controller.abort();
      releaseHistory.resolve();
      releaseRow.resolve();
      await running;
      await handle.close();
    }
  });
}

testWithApp(
  "a live owner and its cancelled status are delivered while inactive history and the owner stay open",
  async (open) => {
    const handle = await open();
    const controller = new AbortController();
    const readStarted = Promise.withResolvers<void>();
    const live = Promise.withResolvers<void>();
    const cancelled = Promise.withResolvers<void>();
    const releaseHistory = Promise.withResolvers<void>();
    const releaseOwner = Promise.withResolvers<void>();
    const frames: JsonPatch[] = [];
    let running: Promise<void> | undefined;
    try {
      const { deps } = handle;
      const project = await deps.projectService.create({ name: "Active owner" });
      const session = await deps.sessionService.create({
        project_id: project.id,
        title: "Conversation",
        status: "in_progress",
        agent: "test",
      });
      const sink = patchSink(controller.signal, (patch) => {
        frames.push(patch);
        if (patch.path === "/session_status" && (patch.value as { status: string }).status === "cancelled") {
          cancelled.resolve();
        }
      });
      running = followSessionRuns(
        session.id,
        project.id,
        deps,
        sink,
        async () => {
          readStarted.resolve();
          await releaseHistory.promise;
          return [];
        },
        async (entry) => {
          const conversation = await entry.conversationReady;
          await sink.write("patch", { op: "replace", path: "/messages", value: conversation.getMessages() });
          live.resolve();
          await releaseOwner.promise;
          return "drained";
        },
      );
      await readStarted.promise;
      const store = deps.sessionService.store;
      const entry = store.create(session.id, inertSessionChannelHooks);
      const conversation = await entry.conversationReady;
      conversation.push({ op: "add", path: "/messages/0", value: finalReply });
      await live.promise;
      await deps.sessionService.transitionStatus(session.id, "cancelled");
      await cancelled.promise;
      expect(conversation.closed).toBe(false);
      expect(frames).toMatchObject([
        { path: "/session_status", value: { status: "in_progress" } },
        { path: "/messages", value: [finalReply] },
        { path: "/session_status", value: { status: "cancelled" } },
      ]);
      store.remove(session.id);
    } finally {
      controller.abort();
      releaseHistory.resolve();
      releaseOwner.resolve();
      await running;
      await handle.close();
    }
  },
);

testWithApp("an already observed conversation recovers a later run that finishes between owner reads", async (open) => {
  const handle = await open();
  const controller = new AbortController();
  const initial = Promise.withResolvers<void>();
  const rowReadStarted = Promise.withResolvers<void>();
  const releaseRow = Promise.withResolvers<void>();
  const restored = Promise.withResolvers<SessionMessage[]>();
  let running: Promise<void> | undefined;
  try {
    const { deps } = handle;
    const project = await deps.projectService.create({ name: "Quick follow-up" });
    const row = await deps.sessionService.create({
      project_id: project.id,
      title: "Conversation",
      status: "completed",
      agent: "test",
    });
    const service = deps.sessionService;
    let suspendRead = false;
    running = followSessionRuns(
      row.id,
      project.id,
      {
        ...deps,
        sessionService: {
          ...service,
          async get(id) {
            if (suspendRead) {
              rowReadStarted.resolve();
              await releaseRow.promise;
            }
            return service.get(id);
          },
        },
      },
      patchSink(controller.signal, (patch) => {
        if (patch.path === "/session_status") initial.resolve();
        if (patch.path === "/messages" && (patch.value as SessionMessage[]).length) {
          restored.resolve(patch.value as SessionMessage[]);
        }
      }),
      async () => [],
      async () => {
        throw new Error("The new owner has already finished");
      },
    );
    await initial.promise;
    suspendRead = true;
    await service.resume(row.id);
    await rowReadStarted.promise;
    const owner = service.store.create(row.id, inertSessionChannelHooks);
    const conversation = await owner.conversationReady;
    conversation.push({ op: "add", path: "/messages/0", value: finalReply });
    conversation.close();
    await service.transitionStatus(row.id, "completed");
    service.store.remove(row.id);
    releaseRow.resolve();
    expect(await Promise.race([restored.promise, Bun.sleep(500).then(() => null)])).toEqual([finalReply]);
  } finally {
    controller.abort();
    releaseRow.resolve();
    await running;
    await handle.close();
  }
});

testWithApp("a followed queue refreshes steering when its harness attaches without a row update", async (open) => {
  const handle = await open();
  const controller = new AbortController();
  const firstQueue = Promise.withResolvers<void>();
  const steeringAvailable = Promise.withResolvers<void>();
  let running: Promise<void> | undefined;
  try {
    const { deps } = handle;
    const project = await deps.projectService.create({ name: "Steering attach" });
    const row = await deps.sessionService.create({ project_id: project.id, title: "Conversation", agent: "test" });
    const store = deps.sessionService.store;
    const owner = store.create(row.id, inertSessionChannelHooks);
    owner.executionSettings = { model: null, params: {} };
    running = streamSession(
      row.id,
      deps,
      {
        ...patchSink(controller.signal, () => {}),
        async write(event, data) {
          if (event !== "queued_messages") return;
          const available = (data as { queue?: { steeringAvailable?: boolean } }).queue?.steeringAvailable;
          if (available === false) firstQueue.resolve();
          if (available === true) steeringAvailable.resolve();
        },
      },
      { projectId: project.id, remote: false, harnessId: null },
    );
    expect(await Promise.race([firstQueue.promise.then(() => "published"), Bun.sleep(500).then(() => "stalled")])).toBe(
      "published",
    );
    expect(
      store.setSession(
        row.id,
        { done: new Promise(() => {}), stop: () => {}, steer: async () => ({ status: "accepted" }) },
        owner,
      ),
    ).toBe(true);
    expect(
      await Promise.race([steeringAvailable.promise.then(() => "available"), Bun.sleep(500).then(() => "stalled")]),
    ).toBe("available");
  } finally {
    controller.abort();
    await running;
    await handle.close();
  }
});

testWithApp(
  "a reconnect gets the current turn state before the transcript, including a missed resume",
  async (open) => {
    const handle = await open();
    try {
      const { deps } = handle;
      const project = await deps.projectService.create({ name: "Turn replay" });
      const row = await deps.sessionService.create({ project_id: project.id, title: "Conversation", agent: "test" });
      const owner = deps.sessionService.store.create(row.id, inertSessionChannelHooks);
      const reconnect = async () => {
        const controller = new AbortController();
        const turns: unknown[] = [];
        const sink = patchSink(controller.signal, (patch) => {
          if (!controller.signal.aborted && patch.path === "/idle_turn") turns.push(patch.value);
          if (patch.path === "/messages") controller.abort();
        });
        await streamSession(row.id, deps, sink, { projectId: project.id, remote: false, harnessId: "test" });
        return turns;
      };
      const idle = { backgroundTasks: [{ id: "watcher", description: "Watch for changes" }] };
      owner.turns.idle(idle);
      expect(await reconnect()).toEqual([idle]);
      owner.turns.busy();
      expect(await reconnect()).toEqual([null]);
    } finally {
      await handle.close();
    }
  },
);
