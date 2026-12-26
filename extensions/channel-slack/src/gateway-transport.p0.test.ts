import { expect, test } from "bun:test";
import type { DeliveryTransport } from "./delivery";
import { gatewayIngress, readGatewayIngress } from "./gateway-ingress";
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
  expect(posts).toEqual([{ target, text: "Synthetic delivery", independent: false }]);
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

test("Slack file downloads cross the gateway in frames within the protocol limit", async () => {
  const data = new Uint8Array(200_000).map((_, index) => index % 253);
  const requests: unknown[] = [];
  let served = data;
  const child = serveGatewayRequests(address, {
    async post() {
      return { kind: "rejected" };
    },
    async slackFile(input) {
      if (input.fileId === "F998") return { kind: "retry" };
      if (input.fileId === "F999") return { kind: "unavailable", reason: "missing_scope" };
      requests.push(input);
      const metadata = { kind: "file" as const, name: "data.csv", mimeType: "text/csv", size: data.length };
      return input.maxBytes === undefined ? metadata : { ...metadata, data: served };
    },
  });
  const frames: number[] = [];
  const client = gatewayRequests(address, async (frame) => {
    const read = gatewayStream();
    for await (const response of child(frame)) {
      const encoded = encodeGatewayFrame(response);
      frames.push(encoded.length);
      for (const value of read(encoded)) client.receive(value);
    }
  });
  const threaded = { ...target, threadTs: "1710000000.000001" };
  expect(await client.slackFile?.({ target: threaded, fileId: "F998" })).toEqual({ kind: "retry" });
  expect(await client.slackFile?.({ target: threaded, fileId: "F999" })).toEqual({
    kind: "unavailable",
    reason: "missing_scope",
  });
  expect(await client.slackFile?.({ target: threaded, fileId: "F123" })).toEqual({
    kind: "file",
    name: "data.csv",
    mimeType: "text/csv",
    size: data.length,
  });
  const downloaded = await client.slackFile?.({ target: threaded, fileId: "F123", maxBytes: data.length });
  expect(downloaded?.kind === "file" && Buffer.from(downloaded.data ?? []).equals(Buffer.from(data))).toBe(true);
  expect(frames.length).toBeGreaterThan(5);
  expect(Math.max(...frames)).toBeLessThanOrEqual(64 * 1024 + 4);
  expect(requests).toEqual([
    { target: threaded, fileId: "F123" },
    { target: threaded, fileId: "F123", maxBytes: data.length },
  ]);

  // A short or oversized body never reaches the worker as a file.
  served = data.subarray(1);
  expect(await client.slackFile?.({ target: threaded, fileId: "F123", maxBytes: data.length })).toEqual({
    kind: "unavailable",
  });
  expect(await client.slackFile?.({ target: threaded, fileId: "F123", maxBytes: 25 * 1024 * 1024 + 1 })).toEqual({
    kind: "unavailable",
  });
  expect(await client.slackFile?.({ target: threaded, fileId: "https://files.slack.com/x" })).toEqual({
    kind: "unavailable",
  });
  expect(requests).toHaveLength(3);
});

test("a busy or lost gateway leaves a Slack file for the next attempt", async () => {
  const client = gatewayRequests(address, async () => {});
  const pending = client.slackFile?.({ target, fileId: "F123", maxBytes: 10 });
  expect(await client.slackFile?.({ target, fileId: "F456" })).toEqual({ kind: "retry" });
  client.close();
  expect(await pending).toEqual({ kind: "retry" });
  expect(await client.slackFile?.({ target, fileId: "F123" })).toEqual({ kind: "retry" });
});

test("gateway ingress frames carry Slack file references and reject altered lists", () => {
  const writes: Uint8Array[] = [];
  const ingress = gatewayIngress(address, (frame) => writes.push(frame));
  const message = {
    appId: "A123",
    botUserId: "U999",
    teamId: "T123",
    channelId: "C123",
    senderId: "U123",
    eventId: "Ev123",
    messageTs: "1710000003.000001",
    threadTs: "1710000003.000001",
    kind: "message" as const,
    text: "",
    files: [{ id: "F123", name: "a.pdf" }],
  };
  void ingress.ingest(message);
  const [frame] = [...gatewayStream()(writes[0])];
  expect(readGatewayIngress(frame, address)?.message).toEqual(message);
  const altered = (files: unknown) => ({ ...(frame as object), message: { ...message, files } });
  expect(readGatewayIngress(altered([]), address)).toBeUndefined();
  expect(readGatewayIngress(altered([{ id: "F123" }, { id: "F123" }]), address)).toBeUndefined();
  expect(readGatewayIngress(altered([{ id: "nope" }]), address)).toBeUndefined();
  expect(
    readGatewayIngress({ ...(frame as object), message: { ...message, files: undefined } }, address),
  ).toBeUndefined();
  ingress.close();
});

test("a download larger than the requested limit is refused even when the receipt agrees", async () => {
  let correlationId = "";
  const read = gatewayStream();
  const client = gatewayRequests(address, async (frame) => {
    for (const value of read(frame)) correlationId = String((value as { correlationId: string }).correlationId);
  });
  const pending = client.slackFile?.({ target, fileId: "F123", maxBytes: 2 });
  await Promise.resolve();
  const frame = { version: 1 as const, ...address, correlationId };
  client.receive({ ...frame, kind: "fileChunk", data: Buffer.from("abc").toString("base64") });
  client.receive({
    ...frame,
    kind: "receipt",
    result: { kind: "file", name: "a.txt", mimeType: "text/plain", size: 3 },
  });
  expect(await pending).toEqual({ kind: "unavailable" });
});

test("a pending thread reply can resume after wake closes the socket before dispatch", async () => {
  const client = gatewayRequests(address, async () => {
    throw new Error("closed");
  });
  client.close();
  const thread = { ...target, threadTs: "1710000000.000001" };
  expect(await client.post({ target: thread, text: "reply", authorize: async () => true })).toEqual({
    kind: "authorizationPending",
  });
  expect(await client.audience?.(thread)).toBe("pending");
});
