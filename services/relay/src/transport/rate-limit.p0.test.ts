import { expect, test } from "bun:test";
import { createRateLimit } from "./rate-limit";

test("a device may burst, then waits for its bucket to refill", () => {
  let time = 0;
  const allow = createRateLimit(2, 3, () => time);
  expect([allow("a"), allow("a"), allow("a"), allow("a")]).toEqual([true, true, true, false]);
  expect(allow("b")).toBe(true);
  time = 500;
  expect([allow("a"), allow("a")]).toEqual([true, false]);
});

test("ephemeral traffic leaves the last device tokens for ordinary sync", () => {
  const allow = createRateLimit(5, 3, () => 0);
  expect(allow("device", 2)).toBe(true);
  expect(allow("device", 2)).toBe(false);
  expect(allow("device")).toBe(true);
  expect(allow("device")).toBe(true);
  expect(allow("device")).toBe(false);
});

test("resource controls and updates leave capacity in the same device bucket as sync", () => {
  const allow = createRateLimit(5, 3, () => 0);
  const replies: unknown[] = [];
  const admit = createLiveAdmission({
    deviceId: "d",
    allow,
    limits: { ...defaultRelayLimits, requestBurst: 3 },
    send: (m) => replies.push(m),
    close: () => {
      throw new Error("sync disconnected");
    },
  });
  for (let i = 0; i < 5; i++)
    admit({ type: "subscribe", spaceOwner: null, topic: "resource_live_v1_topic", requestId: String(i) });
  expect(replies).toHaveLength(4);
  expect(allow("d")).toBe(true);
  expect(allow("d")).toBe(true);
});

import { defaultRelayLimits } from "../limits";
import { createLiveAdmission } from "./live-admission";

test("a one-token burst can admit a resource control after a refill", () => {
  let time = 0;
  const allow = createRateLimit(1, 1, () => time);
  const admit = createLiveAdmission({
    deviceId: "d",
    allow,
    limits: { ...defaultRelayLimits, requestBurst: 1, requestsPerSecond: 1 },
    send() {},
    close() {
      throw new Error("sync disconnected");
    },
  });
  const request = { type: "subscribe", spaceOwner: null, topic: "resource_live_v1_topic", requestId: "one" } as const;
  expect(allow("d")).toBe(true);
  expect(admit(request)).toBe(false);
  time = 1000;
  expect(admit(request)).toBe(true);
  expect(admit(request)).toBe(false);
});
