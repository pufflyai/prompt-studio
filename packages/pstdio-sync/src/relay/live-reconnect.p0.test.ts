import { expect, test } from "bun:test";
import { liveProtocolVersion } from "pstdio-sync-contracts";
import { createLiveConnection } from "./live";

// A raw TCP peer can go silent the way a dropped network path does: it never answers a closing handshake.
// "stall" never answers the upgrade, "silent" upgrades but never sends ready, "ready" upgrades and sends ready.
const silentRelay = (behave: (connection: number) => "stall" | "silent" | "ready") => {
  let connections = 0;
  const server = Bun.listen({
    hostname: "127.0.0.1",
    port: 0,
    socket: {
      data(socket, data) {
        const request = Buffer.from(data).toString();
        if (!request.startsWith("GET")) return;
        const behaviour = behave(++connections);
        if (behaviour === "stall") return;
        const key = /sec-websocket-key: (.*)\r\n/i.exec(request)![1]!.trim();
        const accept = new Bun.CryptoHasher("sha1")
          .update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
          .digest("base64");
        socket.write(
          `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`,
        );
        if (behaviour === "silent") return;
        const payload = Buffer.from(JSON.stringify({ type: "ready", protocolVersion: liveProtocolVersion }));
        socket.write(Buffer.concat([Buffer.from([0x81, payload.length]), payload]));
      },
    },
  });
  return { origin: `http://127.0.0.1:${server.port}`, connections: () => connections, stop: () => server.stop(true) };
};

const until = async (condition: () => boolean, ms = 5_000) => {
  const deadline = Date.now() + ms;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error("Timed out");
    await Bun.sleep(10);
  }
};

test("a live socket whose peer went silent reconnects after its lease ends and one renewal fails", async () => {
  // The first socket goes silent after ready; the next one is healthy.
  const relay = silentRelay(() => "ready");
  const controller = new AbortController();
  const errors: unknown[] = [];
  let accesses = 0;
  const live = createLiveConnection({
    origin: relay.origin,
    projectId: "project",
    signal: controller.signal,
    access: async () => {
      if (++accesses === 2) throw new Error("Environment renewal unavailable");
      return { token: "fixture", expiresAt: new Date(Date.now() + (accesses === 1 ? 1_000 : 60_000)).toISOString() };
    },
    onError: (error) => errors.push(error),
    timeouts: { closeMs: 100 },
  });
  try {
    await until(() => live.status().connected);
    await until(() => relay.connections() === 2 && live.status().connected, 10_000);
    expect(accesses).toBe(3);
    expect(errors.length).toBeGreaterThan(0);
  } finally {
    controller.abort();
    await live.done;
    relay.stop();
  }
}, 15_000);

test("a renewal whose access never settles fails and retries", async () => {
  const relay = silentRelay(() => "ready");
  const controller = new AbortController();
  const errors: unknown[] = [];
  let accesses = 0;
  const live = createLiveConnection({
    origin: relay.origin,
    projectId: "project",
    signal: controller.signal,
    access: async () => {
      if (++accesses === 2) return new Promise<never>(() => {});
      return { token: "fixture", expiresAt: new Date(Date.now() + (accesses === 1 ? 1_000 : 60_000)).toISOString() };
    },
    onError: (error) => errors.push(error),
    timeouts: { accessMs: 200, closeMs: 100 },
  });
  try {
    await until(() => relay.connections() === 2 && live.status().connected, 10_000);
    expect(accesses).toBe(3);
    expect(errors.length).toBeGreaterThan(0);
  } finally {
    controller.abort();
    await live.done;
    relay.stop();
  }
}, 15_000);

test("a live socket that opens but never becomes ready is replaced", async () => {
  const relay = silentRelay((connection) => (connection > 1 ? "ready" : "silent"));
  const controller = new AbortController();
  const errors: unknown[] = [];
  const live = createLiveConnection({
    origin: relay.origin,
    projectId: "project",
    signal: controller.signal,
    access: async () => ({ token: "fixture", expiresAt: new Date(Date.now() + 60_000).toISOString() }),
    onError: (error) => errors.push(error),
    timeouts: { readyMs: 100, closeMs: 100 },
  });
  try {
    await until(() => relay.connections() === 2 && live.status().connected);
    expect(String(errors[0])).toContain("ready");
  } finally {
    controller.abort();
    await live.done;
    relay.stop();
  }
});

test("a manual retry replaces a socket that never became ready", async () => {
  const relay = silentRelay((connection) => (connection > 1 ? "ready" : "silent"));
  const controller = new AbortController();
  const live = createLiveConnection({
    origin: relay.origin,
    projectId: "project",
    signal: controller.signal,
    access: async () => ({ token: "fixture", expiresAt: new Date(Date.now() + 60_000).toISOString() }),
    timeouts: { closeMs: 100, staleMs: 40 },
  });
  try {
    await until(() => relay.connections() === 1);
    await Bun.sleep(50);
    expect(live.status().connected).toBe(false);
    live.retry();
    await until(() => relay.connections() === 2 && live.status().connected, 2_000);
  } finally {
    controller.abort();
    await live.done;
    relay.stop();
  }
});

test("a live socket whose upgrade never gets an answer is replaced without probing the stalled relay", async () => {
  const relay = silentRelay((connection) => (connection > 1 ? "ready" : "stall"));
  const controller = new AbortController();
  const live = createLiveConnection({
    origin: relay.origin,
    projectId: "project",
    signal: controller.signal,
    access: async () => ({ token: "fixture", expiresAt: new Date(Date.now() + 60_000).toISOString() }),
    timeouts: { readyMs: 100, closeMs: 100 },
  });
  try {
    await until(() => live.status().connected);
    // A probe would reach the relay as a third request.
    expect(relay.connections()).toBe(2);
  } finally {
    controller.abort();
    await live.done;
    relay.stop();
  }
});

test("a relay that closes before the lease ends and refuses the old token gets a renewed token", async () => {
  let current: { close(code: number): void } | undefined;
  const refused = new Set<string>();
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request, server) {
      const token = request.headers.get("authorization")?.replace("Bearer ", "") ?? "";
      if (refused.has(token)) return new Response(null, { status: 401 });
      if (server.upgrade(request)) return;
      return new Response(null, { status: 426 });
    },
    websocket: {
      open(socket) {
        current = socket;
        socket.send(JSON.stringify({ type: "ready", protocolVersion: liveProtocolVersion }));
      },
      message() {},
    },
  });
  const controller = new AbortController();
  const errors: unknown[] = [];
  let issued = 0;
  let cached: { token: string; expiresAt: string } | undefined;
  const live = createLiveConnection({
    origin: server.url.origin,
    projectId: "project",
    signal: controller.signal,
    // Like relay access, the token is reused until it expires unless the connection discards it.
    access: async () => {
      cached ??= { token: `token-${++issued}`, expiresAt: new Date(Date.now() + 60_000).toISOString() };
      return cached;
    },
    discardAccess: () => {
      cached = undefined;
    },
    onError: (error) => errors.push(error),
  });
  try {
    await until(() => live.status().connected);
    refused.add("token-1");
    current!.close(1008);
    await until(() => live.status().connected && issued === 2, 10_000);
    expect(errors.map(String).join("\n")).toContain("HTTP 401");
  } finally {
    controller.abort();
    await live.done;
    await server.stop(true);
  }
}, 15_000);

test("a relay that is unavailable keeps the token and reconnects once it recovers", async () => {
  let unavailable = 2;
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request, server) {
      // The handshake and its follow-up probe both see the outage.
      if (unavailable > 0) {
        if (request.headers.get("upgrade") !== "websocket") unavailable--;
        return new Response(null, { status: 503 });
      }
      if (server.upgrade(request)) return;
      return new Response(null, { status: 426 });
    },
    websocket: {
      open(socket) {
        socket.send(JSON.stringify({ type: "ready", protocolVersion: liveProtocolVersion }));
      },
      message() {},
    },
  });
  const controller = new AbortController();
  const errors: unknown[] = [];
  let discarded = 0;
  const live = createLiveConnection({
    origin: server.url.origin,
    projectId: "project",
    signal: controller.signal,
    access: async () => ({ token: "fixture", expiresAt: new Date(Date.now() + 60_000).toISOString() }),
    discardAccess: () => discarded++,
    onError: (error) => errors.push(error),
  });
  try {
    await until(() => live.status().connected, 10_000);
    expect(discarded).toBe(0);
    expect(errors.map(String).join("\n")).toContain("HTTP 503");
  } finally {
    controller.abort();
    await live.done;
    await server.stop(true);
  }
}, 15_000);

test("a relay that ends the lease just before the device's expiry renews without an error", async () => {
  let current: { close(code: number): void } | undefined;
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request, server) {
      if (server.upgrade(request)) return;
      return new Response(null, { status: 426 });
    },
    websocket: {
      open(socket) {
        current = socket;
        socket.send(JSON.stringify({ type: "ready", protocolVersion: liveProtocolVersion }));
      },
      message() {},
    },
  });
  const controller = new AbortController();
  const errors: unknown[] = [];
  const disconnects: string[] = [];
  let issued = 0;
  let cached: { token: string; expiresAt: string } | undefined;
  const live = createLiveConnection({
    origin: server.url.origin,
    projectId: "project",
    signal: controller.signal,
    access: async () => {
      if (cached && Date.now() >= Date.parse(cached.expiresAt)) cached = undefined;
      cached ??= {
        token: `token-${++issued}`,
        expiresAt: new Date(Date.now() + (issued === 1 ? 3_000 : 60_000)).toISOString(),
      };
      return cached;
    },
    discardAccess: () => {
      cached = undefined;
    },
    onError: (error) => errors.push(error),
  });
  const stop = live.listen((event) => {
    if (event.type === "disconnected") disconnects.push(event.reason);
  });
  try {
    await until(() => live.status().connected);
    // The relay's clock reaches the lease end a little before the device's.
    current!.close(1008);
    await until(() => issued === 2 && live.status().connected, 10_000);
    expect(errors).toEqual([]);
    expect(disconnects).toEqual(["renewal"]);
  } finally {
    stop();
    controller.abort();
    await live.done;
    await server.stop(true);
  }
}, 15_000);
