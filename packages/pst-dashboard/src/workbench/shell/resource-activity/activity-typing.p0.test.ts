import { expect, test } from "bun:test";
import { createMemoryActivity } from "@pstdio/sdk/testing";
import type { ResourceActivityBinding } from "../../model/registries/resources/resource-activity";
import { observeTyping, type TypingNames, typingSender } from "./activity-typing";

test("typing hides local echoes, clears only the stopped thread and expires a lost stop", async () => {
  let names: Map<string | null, string[]> = new Map();
  const controller = new AbortController();
  const receive = observeTyping(
    "sam",
    controller.signal,
    (next) => {
      names = next;
    },
    25,
  );
  const signal = { deviceId: null, participantId: "jordan", name: "Jordan", active: true, thread: "root" };
  receive({ ...signal, participantId: "sam" });
  expect(names.size).toBe(0);
  receive(signal);
  receive(signal);
  receive({ ...signal, thread: null });
  expect(names.get("root")).toEqual(["Jordan"]);
  receive({ ...signal, active: false });
  expect(names.has("root")).toBe(false);
  expect(names.get(null)).toEqual(["Jordan"]);
  await Bun.sleep(50);
  expect(names.size).toBe(0);
  controller.abort();
});

test("a remote device cannot cancel or hide a writer with the same participant ID", () => {
  const controller = new AbortController();
  let names: TypingNames = new Map();
  const receive = observeTyping("same", controller.signal, (next) => {
    names = next;
  });
  const signal = { participantId: "same", thread: null, active: true, name: "Jordan", deviceId: "phone" };
  receive(signal);
  receive({ ...signal, deviceId: "tablet", name: "Robin" });
  receive({ ...signal, active: false });
  expect(names.get(null)).toEqual(["Robin"]);
  controller.abort();
});

test("reopening a reply supersedes a queued stop even when the previous input is still sending", async () => {
  const release = Promise.withResolvers<void>();
  const signals: boolean[] = [];
  const binding: ResourceActivityBinding = {
    capabilities: { comments: true },
    api: createMemoryActivity(),
    watch: async () => {},
    typing: async (_, event) => {
      signals.push(event.active);
      await release.promise;
    },
  };
  const resource = { projectId: "project", extensionId: "owner", type: "ticket", id: "ticket" };
  const first = typingSender(binding, resource, "root");
  first.input();
  first.input();
  first.stop();
  const second = typingSender(binding, resource, "root");
  second.input();
  release.resolve();
  await Bun.sleep(0);
  expect(signals).toEqual([true, true]);
  second.stop();
  expect(signals.at(-1)).toBe(false);
});

test("Activity can load without the secure context UUID API", async () => {
  const path = new URL("./activity-typing.ts", import.meta.url);
  const process = Bun.spawn([
    "bun",
    "-e",
    `Object.defineProperty(crypto,"randomUUID",{value:undefined}); await import("${path.href}")`,
  ]);
  expect(await process.exited).toBe(0);
});

test.each([4900, 5200])("a request finishing at %i ms drops stale input but still sends a stop", async (finish) => {
  let now = 0;
  const release = Promise.withResolvers<void>();
  const signals: boolean[] = [];
  const binding: ResourceActivityBinding = {
    capabilities: { comments: true },
    api: createMemoryActivity(),
    watch: async () => {},
    typing: async (_, event) => {
      signals.push(event.active);
      await release.promise;
    },
  };
  const resource = { projectId: "project", extensionId: "owner", type: "ticket", id: "ticket" };
  const sender = typingSender(binding, resource, null, () => now);
  const reply = typingSender(binding, resource, "thread", () => now);
  sender.input();
  reply.input();
  now = 1100;
  sender.input();
  reply.stop();
  now = finish;
  release.resolve();
  await Bun.sleep(0);
  expect(signals).toEqual([true, true, false]);
});
