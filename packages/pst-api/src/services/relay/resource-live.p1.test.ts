import { expect, test } from "bun:test";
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
  const packets: LiveClientMessage[] = [];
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
        if (deviceId === "a") packets.push(m);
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
    for (const frame of packets.splice(0)) {
      if (frame.type !== "publish") throw new Error("unexpected control");
      expect(JSON.stringify(frame)).not.toContain("highlight");
      await b.bridge.receive({ ...frame, type: "event", deviceId: "a", personId: "a-person" });
    }
  };
  try {
    const view = await a.open("board", []);
    const second = await a.open("board", []);
    await b.open("board", changes);
    await b.open("other", other);
    await Bun.sleep(200);
    await deliver();
    expect(changes.at(-1)).toMatchObject({ kind: "snapshot", people: [{ personId: "a-person", views: [{}, {}] }] });
    expect(other).toHaveLength(0);
    expect(await view.send({ kind: "event", name: "highlight", value: { id: 3 } })).toBe("invalid");
    expect(await view.send({ kind: "event", name: "highlight", value: { id: "card" } })).toBe("sent");
    await deliver();
    expect(changes.at(-1)).toMatchObject({ kind: "event", name: "highlight", value: { id: "card" } });
    const late: unknown[] = [];
    await b.open("board", late);
    expect(late.some((v) => !!v && typeof v === "object" && "kind" in v && v.kind === "event")).toBe(false);
    for (let x = 0; x < 100; x++) await view.send({ kind: "state", value: { x } });
    await Bun.sleep(250);
    expect(packets.length).toBeLessThan(6);
    await deliver();
    expect(JSON.stringify(changes.at(-1))).toContain('"x":99');
    await view.send({ kind: "state", value: null });
    await Bun.sleep(150);
    await deliver();
    expect(JSON.stringify(changes.at(-1))).not.toContain('"x":99');
    view.close();
    second.close();
    await Bun.sleep(100);
    await deliver();
    expect(changes.at(-1)).toMatchObject({ kind: "snapshot", people: [] });
    expect(a.topics.size).toBe(1);
    b.bridge.clearSpace();
    expect(late.at(-1)).toEqual({ kind: "unavailable" });
    expect(await view.send({ kind: "event", name: "highlight", value: { id: "offline" } })).toBe("unavailable");
  } finally {
    await a.bridge.close();
    await b.bridge.close();
    a.manager.close();
    b.manager.close();
  }
});
