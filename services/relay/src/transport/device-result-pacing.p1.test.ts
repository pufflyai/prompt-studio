import { expect, test } from "bun:test";
import { createDeviceResultPacer } from "pstdio-sync/relay";
import { defaultRelayLimits } from "../limits";
import { createLiveAdmission } from "./live-admission";
import { createRateLimit } from "./rate-limit";

test("sustained workspace video replies keep the device connection open", async () => {
  let now = 0;
  let closed = false;
  const limits = defaultRelayLimits;
  const admit = createLiveAdmission({
    limits,
    deviceId: "device",
    allow: createRateLimit(limits.requestsPerSecond, limits.requestBurst, () => now),
    send: () => {},
    close: () => {
      closed = true;
    },
  });
  const pace = createDeviceResultPacer(
    () => now,
    async (ms) => {
      now += ms;
    },
  );
  const signal = new AbortController().signal;
  const reply = { status: 200, body: { size: 16 * 1024 * 1024, data: Buffer.alloc(256 * 1024).toString("base64") } };
  const size = JSON.stringify(reply).length;
  for (let i = 0; i < 64; i++) {
    now += 250;
    await pace(size, signal);
    // One challenge response and the 12 KiB device command result frames.
    for (let n = 0; n < 1 + Math.ceil(size / (12 * 1024)); n++) {
      expect(admit({ type: "result", id: "read", payload: "chunk", done: true })).toBe(true);
    }
  }
  expect(closed).toBe(false);
});
