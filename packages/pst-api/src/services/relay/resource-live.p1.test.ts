import { expect, jest, test } from "bun:test";
import { createSyncSpace } from "pst-sync/encryption";
import type { LiveClientMessage } from "pst-sync-contracts";
import { createNativeSessionPresence } from "../native-documents/session-presence";
import { createNativeDocumentLive } from "./native-document-live";

test("encrypted views share the latest state but never replay events or infer identity from payloads", async () => {
  const projectId = "p";
  const space = await createSyncSpace({
    projectId,
    spaceOwner: null,
    keys: [{ generation: 1, secret: Buffer.alloc(32, 1).toString("base64url") }],
  });
  const packets: LiveClientMessage[] = [],
    replies: LiveClientMessage[] = [];
  const setup = (deviceId: string) => {
    const manager = createNativeSessionPresence({
      deviceId,
      identity: async () => ({ label: "secret", deviceName: "private" }),
    });
    const topics = new Set<string>();
    const bridge = createNativeDocumentLive({
      projectId,
      deviceId,
      live: manager.live,
      send: (m) => {
        (deviceId === "a" ? packets : replies).push(m);
        return true;
      },
      subscribe: (topic, ready) => {
        topics.add(topic);
        queueMicrotask(ready);
        return () => topics.delete(topic);
      },
    });
    bridge.setSpace(space);
    const open = (resource: string, updates: unknown[]) =>
      manager.resources.open({
        projectId,
        resource,
        participant: { personId: `${deviceId}-person`, deviceId, actor: { kind: "human" }, displayName: "alias" },
        definition: { state: { x: "number" }, events: { highlight: { id: "string" } } },
        receive: (update) => {
          updates.push(update);
        },
      });
    return { manager, topics, bridge, open };
  };
  const a = setup("a"),
    b = setup("b");
  const changes: unknown[] = [],
    other: unknown[] = [];
  const deliver = async () => {
    for (const frame of replies.splice(0)) {
      if (frame.type === "publish")
        await a.bridge.receive({ ...frame, type: "event", deviceId: "b", personId: "b-person" });
    }
    for (const frame of packets.splice(0)) {
      if (frame.type !== "publish") throw new Error("unexpected control");
      expect(JSON.stringify(frame)).not.toContain("highlight");
      await b.bridge.receive({ ...frame, type: "event", deviceId: "a", personId: "a-person" });
    }
  };
  try {
    const view = await a.open("board", []);
    const second = await a.open("board", []);
    const firstReader = await b.open("board", changes);
    await b.open("other", other);
    await Bun.sleep(200);
    await deliver();
    expect(changes.at(-1)).toMatchObject({ kind: "snapshot", people: [{ personId: "a-person", views: [{}, {}] }] });
    expect(other).toHaveLength(0);
    expect(await view.send({ kind: "event", name: "highlight", value: { id: 3 } })).toBe("invalid");
    expect(await view.send({ kind: "event", name: "highlight", value: { id: "card" } })).toBe("sent");
    const late: unknown[] = [];
    const previous = packets.slice();
    const lateReader = await b.open("board", late);
    await deliver();
    // Regular states arrive on a timer, so only the events are counted.
    const events = () => changes.filter((update) => (update as { kind: string }).kind === "event");
    expect(events()).toMatchObject([{ name: "highlight", value: { id: "card" } }]);
    packets.push(...previous);
    await deliver();
    expect(events()).toHaveLength(1);
    expect(JSON.stringify(late)).not.toContain("highlight");
    for (let x = 0; x < 100; x++) await view.send({ kind: "state", value: { x } });
    await Bun.sleep(250);
    const older = packets.slice();
    expect(packets.length).toBeLessThan(6);
    await deliver();
    expect(JSON.stringify(changes.at(-1))).toContain('"x":99');
    await view.send({ kind: "state", value: null });
    await Bun.sleep(150);
    await deliver();
    packets.push(...older);
    await deliver();
    expect(JSON.stringify(changes.at(-1))).not.toContain('"x":99');
    view.close();
    second.close();
    await Bun.sleep(100);
    await deliver();
    expect(changes.at(-1)).toMatchObject({
      kind: "snapshot",
      people: [{ personId: "b-person", views: [{ viewId: lateReader.viewId }] }],
    });
    lateReader.close();
    expect(changes.at(-1)).toMatchObject({ kind: "snapshot", people: [] });
    packets.push(...older);
    await deliver();
    expect(changes.at(-1)).toMatchObject({ kind: "snapshot", people: [] });
    expect(a.topics.size).toBe(1);
    firstReader.close();
    const reopened: unknown[] = [];
    await b.open("board", reopened);
    packets.push(...older);
    await deliver();
    expect(reopened).toHaveLength(0);
    b.bridge.clearSpace();
    expect(reopened.at(-1)).toEqual({ kind: "unavailable" });
    b.bridge.setSpace(space);
    const rejoined: unknown[] = [];
    await b.open("board", rejoined);
    packets.push(...previous);
    await deliver();
    // A state sent shortly before the view rejoined may still arrive. An event may not.
    expect(JSON.stringify(rejoined)).not.toContain("highlight");
    expect(await view.send({ kind: "event", name: "highlight", value: { id: "offline" } })).toBe("unavailable");
  } finally {
    await a.bridge.close();
    await b.bridge.close();
    a.manager.close();
    b.manager.close();
  }
});

test("encrypted incoming values use the same UTF-8 byte limit as outgoing state", async () => {
  const { sealLive } = await import("pst-sync/encryption");
  const projectId = "p";
  const space = await createSyncSpace({
    projectId,
    spaceOwner: null,
    keys: [{ generation: 1, secret: Buffer.alloc(32, 1).toString("base64url") }],
  });
  const manager = createNativeSessionPresence({
    deviceId: "b",
    identity: async () => ({ label: "secret", deviceName: "private" }),
  });
  let address = "";
  const bridge = createNativeDocumentLive({
    projectId,
    deviceId: "b",
    live: manager.live,
    send: () => true,
    subscribe: (topic, ready) => {
      if (topic.startsWith("resource_live_v1_")) address = topic;
      queueMicrotask(ready);
      return () => {};
    },
  });
  bridge.setSpace(space);
  const updates: unknown[] = [];
  try {
    const view = await manager.resources.open({
      projectId,
      resource: "board",
      participant: { personId: "human", deviceId: "b", displayName: "alias", actor: { kind: "human" } },
      definition: { state: { a: "string", b: "string", c: "string" }, events: {} },
      receive: (update) => updates.push(update),
    });
    const content = "ä".repeat(512);
    const message = { kind: "state", value: { a: content, b: content, c: content } } as const;
    expect(await view.send(message)).toBe("invalid");
    const frame = { version: 1, viewId: crypto.randomUUID(), sequence: 1, at: Date.now(), message };
    const encrypted = await sealLive(space, "a", address, new TextEncoder().encode(JSON.stringify(frame)));
    await bridge.receive({ ...encrypted, type: "event", personId: "peer", deviceId: "a" });
    expect(updates).toHaveLength(0);
  } finally {
    await bridge.close();
    manager.close();
  }
});

test("event bursts cannot starve the next state clear", async () => {
  const manager = createNativeSessionPresence({
    deviceId: "a",
    identity: async () => ({ label: "alias", deviceName: "device" }),
  });
  const sent: unknown[] = [];
  manager.resources.bind("p", async () => ({
    available: () => true,
    close: () => {},
    send: async (frame) => {
      sent.push(frame.message);
      return true;
    },
  }));
  try {
    const view = await manager.resources.open({
      projectId: "p",
      resource: "board",
      participant: { personId: "human", deviceId: "a", displayName: "alias", actor: { kind: "human" } },
      definition: { state: { x: "number" }, events: { pulse: {} } },
      receive: () => {},
    });
    await view.send({ kind: "state", value: { x: 1 } });
    await Bun.sleep(140);
    for (let i = 0; i < 20; i++) await view.send({ kind: "event", name: "pulse", value: {} });
    await view.send({ kind: "state", value: null });
    await Bun.sleep(150);
    expect(sent.at(-1)).toEqual({ kind: "state", value: null });
  } finally {
    manager.close();
  }
});

test("closing two views keeps their shared channel open until both leave messages finish", async () => {
  const manager = createNativeSessionPresence({
    deviceId: "a",
    identity: async () => ({ label: "alias", deviceName: "device" }),
  });
  const first = Promise.withResolvers<void>();
  const closed = Promise.withResolvers<void>();
  const finished: string[] = [];
  let slowView: string;
  manager.resources.bind("p", async () => ({
    available: () => true,
    close() {
      finished.push("closed");
      closed.resolve();
    },
    async send(frame) {
      if (frame.message.kind === "leave") {
        if (frame.viewId === slowView) await first.promise;
        finished.push(frame.viewId);
      }
      return true;
    },
  }));
  const open = () =>
    manager.resources.open({
      projectId: "p",
      resource: "board",
      participant: { personId: "human", deviceId: "a", displayName: "alias", actor: { kind: "human" } },
      definition: { state: { x: "number" }, events: {} },
      receive: () => {},
    });
  try {
    const a = await open();
    const b = await open();
    slowView = a.viewId;
    a.close();
    b.close();
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(finished).toEqual([b.viewId]);
    first.resolve();
    await closed.promise;
    expect(finished).toEqual([b.viewId, a.viewId, "closed"]);
  } finally {
    first.resolve();
    manager.close();
  }
});

test("opening a changed live definition retires incompatible views and their posting tokens", async () => {
  const manager = createNativeSessionPresence({
    deviceId: "a",
    identity: async () => ({ label: "alias", deviceName: "device" }),
  });
  const updates: unknown[] = [];
  manager.resources.bind("p", async () => ({
    available: () => true,
    close() {},
    send: async () => true,
  }));
  const open = (field: "number" | "string") =>
    manager.resources.open({
      projectId: "p",
      resource: "board",
      participant: { personId: "human", deviceId: "a", displayName: "alias", actor: { kind: "human" } },
      definition: { state: { x: field }, events: {} },
      receive: (update) => updates.push(update),
    });
  try {
    const original = await open("number");
    const peer = await open("number");
    expect(updates.at(-1)).toMatchObject({ kind: "snapshot" });
    updates.length = 0;
    const replacement = await open("string");
    expect(updates).toEqual([{ kind: "unavailable" }, { kind: "unavailable" }]);
    expect(await manager.resources.publish("p", original.token, { kind: "state", value: { x: 1 } })).toBe(
      "unavailable",
    );
    expect(await peer.send({ kind: "state", value: { x: 1 } })).toBe("unavailable");
    original.close();
    expect(await replacement.send({ kind: "state", value: { x: "new" } })).toBe("sent");
    expect(await replacement.send({ kind: "state", value: { x: 2 } })).toBe("invalid");
  } finally {
    manager.close();
  }
});

test("sibling views share state and one-time events without echoing or replaying them", async () => {
  const manager = createNativeSessionPresence({
    deviceId: "a",
    identity: async () => ({ label: "alias", deviceName: "device" }),
  });
  manager.resources.bind("p", async () => ({
    available: () => true,
    close() {},
    send: async () => true,
  }));
  const open = (updates: unknown[]) =>
    manager.resources.open({
      projectId: "p",
      resource: "board",
      participant: { personId: "human", deviceId: "a", displayName: "alias", actor: { kind: "human" } },
      definition: { state: { x: "number" }, events: { highlight: {} } },
      receive: (update) => updates.push(update),
    });
  const a: unknown[] = [],
    b: unknown[] = [],
    c: unknown[] = [];
  try {
    const first = await open(a);
    const second = await open(b);
    await first.send({ kind: "state", value: { x: 5 } });
    await Bun.sleep(150);
    expect(b.at(-1)).toMatchObject({
      people: [{ personId: "human", self: true, views: [{ viewId: first.viewId, state: { x: 5 } }] }],
    });
    expect(a.at(-1)).toMatchObject({ people: [{ views: [{ viewId: second.viewId }] }] });
    expect(await first.send({ kind: "event", name: "highlight", value: {} })).toBe("sent");
    expect(b.at(-1)).toMatchObject({ kind: "event", name: "highlight", sender: { viewId: first.viewId } });
    expect(JSON.stringify(a)).not.toContain("highlight");
    const late = await open(c);
    expect(JSON.stringify(c)).not.toContain("highlight");
    expect(c.at(-1)).toMatchObject({ people: [{ personId: "human", views: [{}, {}] }] });
    first.close();
    late.close();
    expect(b.at(-1)).toEqual({ kind: "snapshot", people: [] });
  } finally {
    manager.close();
  }
});

test("an idle view answers a new member once and local motion survives an exhausted relay budget", async () => {
  jest.useFakeTimers();
  const manager = createNativeSessionPresence({
    deviceId: "a",
    identity: async () => ({ label: "alias", deviceName: "device" }),
  });
  const sent: string[] = [];
  let receive!: Parameters<Parameters<typeof manager.resources.bind>[1]>[1];
  manager.resources.bind("p", async (_, accept) => {
    receive = accept;
    return {
      available: () => true,
      close() {},
      send: async (frame) => {
        sent.push(frame.viewId);
        return true;
      },
    };
  });
  const updates: unknown[] = [];
  const open = () =>
    manager.resources.open({
      projectId: "p",
      resource: "board",
      participant: { personId: "human", deviceId: "a", displayName: "alias", actor: { kind: "human" } },
      definition: { state: { x: "number" }, events: { point: { x: "number" } } },
      receive: (update) => updates.push(update),
    });
  const advance = async (ms: number) => {
    jest.advanceTimersByTime(ms);
    await Promise.resolve();
  };
  try {
    const first = await open();
    await first.send({ kind: "state", value: { x: 1 } });
    await advance(200);
    const remote = crypto.randomUUID();
    const announce = (sequence: number) =>
      receive(
        {
          at: Date.now(),
          version: 1,
          viewId: remote,
          sequence,
          message: { kind: "state", value: null },
        },
        "peer",
        "device",
      );
    announce(1);
    await advance(200);
    announce(2);
    await advance(200);
    expect(sent).toEqual([first.viewId, first.viewId]);
    for (let i = 0; i < 12; i++) await open();
    await advance(100);
    updates.length = 0;
    for (let x = 2; x <= 40; x++) await first.send({ kind: "state", value: { x } });
    await advance(50);
    expect(JSON.stringify(updates)).toContain('"x":40');
    expect(JSON.stringify(updates)).not.toContain('"x":39');
    expect(sent.length).toBe(12);
    // State traffic consumed every relay slot. Four local highlights still fit
    // the event limit, without borrowing a slot from the pending departure.
    const event = { kind: "event", name: "point", value: { x: 1 } } as const;
    for (let i = 0; i < 4; i++) expect(await first.send(event)).toBe("sent");
    expect(await first.send(event)).toBe("limited");
    expect(sent.length).toBe(12);
    first.close();
    expect(sent.length).toBe(12);
    await advance(400);
    // Departure takes the first available slot even with pending announcements.
    expect(sent[12]).toBe(first.viewId);
  } finally {
    manager.close();
    jest.useRealTimers();
  }
});
