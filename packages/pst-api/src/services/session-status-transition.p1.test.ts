import { expect } from "bun:test";
import { inertSessionChannelHooks } from "../features/sessions/session-store.test-utils";
import { EventBus } from "../features/sync/event-bus";
import { pauseFirstSessionRead, testLocalServices } from "./local-services.test-fixture";
import { createSessionService } from "./session-service";

testLocalServices(
  "a delayed terminal transition preserves the replacement run and its queued messages",
  async (store) => {
    const { sessionsDb, read, release } = pauseFirstSessionRead(store.sessions);
    try {
      const raw = store.sessions;
      const queue = store.queue;
      const project = await store.projects.create({ name: "Stale transition" });
      const session = await raw.create({ project_id: project.id, title: "Run", agent: "test" });
      const eventBus = new EventBus();
      const service = createSessionService({
        sessionsDb,
        eventBus,
      });
      const cancelling = service.transitionStatus(session.id, "cancelled", {
        expectedLastRequestStarted: session.last_request_started,
      });
      await read;
      await raw.update(session.id, { last_request_started: "2099-01-01T00:00:00.000Z" });
      await raw.insertEntryForActive({ id: session.id, prompt: "Replacement follow-up", request_kind: "follow_up" });
      const before = await raw.get(session.id);
      release();
      expect(await cancelling).toBeNull();
      expect(await raw.get(session.id)).toEqual(before);
      expect(await queue.listPendingBySession(session.id)).toHaveLength(1);
      expect(eventBus.seq).toBe(0);
    } finally {
      release();
    }
  },
);

testLocalServices("a delayed completion cannot undo Stop or release its saved follow-ups", async (store) => {
  const { sessionsDb, read, release } = pauseFirstSessionRead(store.sessions);
  let removeOwner = () => {};
  try {
    const raw = store.sessions;
    const queue = store.queue;
    const project = await store.projects.create({ name: "Stopped completion" });
    const session = await raw.create({ project_id: project.id, title: "Run", agent: "test" });
    await raw.insertEntryForActive({ id: session.id, prompt: "Saved follow-up", request_kind: "follow_up" });
    const released: string[] = [];
    const service = createSessionService({
      sessionsDb,
      eventBus: new EventBus(),
      onCapacityAvailable: async () => {
        released.push((await raw.get(session.id))!.status);
      },
    });
    const owner = service.store.create(session.id, inertSessionChannelHooks);
    removeOwner = () => service.store.remove(session.id, owner);
    const completing = service.transitionStatus(session.id, "completed", { expectedOwner: owner });
    await read;
    await service.cancel(session.id);
    release();
    expect(await completing).toBeNull();
    expect(await raw.get(session.id)).toMatchObject({ status: "cancelled" });
    expect((await queue.listPendingBySession(session.id)).map((entry) => entry.prompt)).toEqual(["Saved follow-up"]);
    expect(released).toEqual(["cancelled"]);
  } finally {
    release();
    removeOwner();
  }
});
