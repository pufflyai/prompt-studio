import { expect, test } from "bun:test";
import type { DeliveryTransport } from "./delivery";
import { encodeGatewayFrame, gatewayStream } from "./gateway-protocol";
import { gatewayRequests, serveGatewayRequests } from "./gateway-transport";

const address = { teamId: "T123", generation: 1 };
const target = { ...address, channelId: "C123" };

test("decodes fragmented and coalesced private frames without buffering past a frame", () => {
  const health = { version: 1 as const, ...address, health: "verified" };
  const frame = encodeGatewayFrame(health);
  const reader = gatewayStream();
  expect([...reader(frame.subarray(0, 3))]).toEqual([]);
  expect([...reader(Buffer.concat([frame.subarray(3), frame]))]).toEqual([
    { version: 1, ...address, health: "verified" },
    { version: 1, ...address, health: "verified" },
  ]);
  expect(() => [...reader(Buffer.from([0, 1, 0, 1]))]).toThrow("frame length");
});

test("returns only the receipt correlated to the current send", async () => {
  const writes: Uint8Array[] = [];
  const posts: Parameters<DeliveryTransport["post"]>[0][] = [];
  const child = serveGatewayRequests(address, {
    async post(value) {
      posts.push(value);
      return { kind: "delivered", messageId: "1710000000.123456" };
    },
  });
  const client = gatewayRequests(address, async (frame) => {
    writes.push(frame);
    for await (const response of child(frame)) {
      client.receive({ ...response, correlationId: crypto.randomUUID() });
      client.receive(response);
    }
  });
  expect(await client.post({ target, text: "Synthetic delivery" })).toEqual({
    kind: "delivered",
    messageId: "1710000000.123456",
  });
  expect(posts).toEqual([{ target, text: "Synthetic delivery" }]);
  expect(writes).toHaveLength(1);
});

test("rejects stale targets and treats loss of a live request as uncertain", async () => {
  const writes: Uint8Array[] = [];
  const client = gatewayRequests(address, async (frame) => {
    writes.push(frame);
  });
  expect(await client.post({ target: { ...target, generation: 2 }, text: "Stale" })).toEqual({ kind: "rejected" });
  const pending = client.post({ target, text: "Pending" });
  client.close();
  expect(await pending).toEqual({ kind: "uncertain" });
  expect(writes).toHaveLength(1);
  expect(await client.post({ target, text: "Closed" })).toEqual({ kind: "rejected" });
});

test.each([false, true])("a lost gateway can restore a write before permission is sent (sent: %s)", async (permit) => {
  const { promise: permissionSent, resolve: sent } = Promise.withResolvers<void>();
  const { promise: delayedAuthorization, resolve: authorize } = Promise.withResolvers<boolean>();
  const read = gatewayStream();
  const client = gatewayRequests(address, async (frame) => {
    for (const value of read(frame)) {
      if (!value || typeof value !== "object" || !("kind" in value)) continue;
      if (value.kind === "writePermission") sent();
      else client.receive({ ...value, kind: "checkWrite" });
    }
  });
  const pending = client.post({
    target: { ...target, threadTs: "1710000000.000001" },
    text: "Synthetic delivery",
    authorize: () => delayedAuthorization,
  });
  if (permit) {
    authorize(true);
    await permissionSent;
  }
  client.close();
  authorize(false);
  expect(await pending).toEqual({ kind: permit ? "uncertain" : "authorizationPending" });
});
