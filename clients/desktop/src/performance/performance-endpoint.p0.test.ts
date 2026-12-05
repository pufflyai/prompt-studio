import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { connect, Server, Socket } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { readPerformanceEndpointDescriptor, resolvePstdioPerformanceEndpoint } from "pstdio-paths";
import { openPerformanceEndpoint } from "./performance-endpoint";

const roots: string[] = [];
const commands = new Set<{ controller: AbortController; done: Promise<string> }>();
const endpointPath = () => {
  const root = mkdtempSync(join(tmpdir(), "pstdio-perf-"));
  roots.push(root);
  return resolvePstdioPerformanceEndpoint({ env: { PSTDIO_HOME: root } });
};

const read = async (path: string, credential?: string) => {
  const descriptor = readPerformanceEndpointDescriptor(path);
  if (!descriptor) return null;
  return new Promise<unknown>((resolve, reject) => {
    const socket = connect(descriptor.port, "127.0.0.1");
    let body = "";
    socket.setEncoding("utf8");
    socket.on("connect", () => socket.write(`${credential ?? descriptor.token}\n`));
    socket.on("data", (chunk: string) => {
      body += chunk;
    });
    socket.on("end", () => resolve(body ? JSON.parse(body) : null));
    socket.on("error", reject);
  });
};

afterEach(async () => {
  // A timed-out ACL probe must stop before its credential directory is removed.
  for (const command of commands) command.controller.abort();
  await Promise.allSettled([...commands].map((command) => command.done));
  commands.clear();
  for (const root of roots) rmSync(root, { force: true, recursive: true });
  roots.length = 0;
});

describe("performance endpoint", () => {
  test("does not read a snapshot for a connection without its credential", async () => {
    const path = endpointPath();
    let reads = 0;
    const endpoint = await openPerformanceEndpoint(path, () => ({ reads: ++reads }));
    try {
      expect(await read(path, "wrong-token")).toBeNull();
      expect(await read(path, "")).toBeNull();
      expect(reads).toBe(0);
    } finally {
      await endpoint.close();
    }
  });

  test("answers authenticated local connections and removes credentials when closed", async () => {
    const path = endpointPath();
    let reads = 0;
    const endpoint = await openPerformanceEndpoint(path, () => ({ reads: ++reads }));
    try {
      expect(await read(path)).toEqual({ reads: 1 });
      expect(await read(path)).toEqual({ reads: 2 });
      if (process.platform !== "win32") {
        expect(statSync(path).mode & 0o777).toBe(0o600);
        expect(statSync(dirname(path)).mode & 0o777).toBe(0o700);
      }
    } finally {
      await endpoint.close();
    }
    expect(existsSync(path)).toBe(false);
    expect(await read(path)).toBeNull();
  });

  test("closes even when a client never authenticates or closes its side", async () => {
    const path = endpointPath();
    const endpoint = await openPerformanceEndpoint(path, () => ({ ok: true }));
    const descriptor = readPerformanceEndpointDescriptor(path)!;
    const client = connect({ port: descriptor.port, host: "127.0.0.1", allowHalfOpen: true });
    await new Promise((resolve) => client.once("connect", resolve));
    const closed = await Promise.race([
      endpoint.close().then(() => "closed"),
      new Promise((resolve) => setTimeout(() => resolve("stalled"), 1_000)),
    ]);
    client.destroy();
    expect(closed).toBe("closed");
  });

  test("preserves an active owner and rotates credentials when reopened", async () => {
    const path = endpointPath();
    const endpoint = await openPerformanceEndpoint(path, () => ({ ok: true }));
    const first = readPerformanceEndpointDescriptor(path)!;
    await expect(openPerformanceEndpoint(path, () => null)).rejects.toThrow("Another app");
    expect(await read(path)).toEqual({ ok: true });
    await endpoint.close();
    const restarted = await openPerformanceEndpoint(path, () => ({ restarted: true }));
    try {
      expect(readPerformanceEndpointDescriptor(path)?.token).not.toBe(first.token);
      expect(await read(path, first.token)).toBeNull();
      expect(await read(path)).toEqual({ restarted: true });
    } finally {
      await restarted.close();
    }
  });
});

test("an oversized credential cannot keep feeding a rejected connection", async () => {
  const path = endpointPath();
  let reads = 0;
  const endpoint = await openPerformanceEndpoint(path, () => ({ reads: ++reads }));
  const { port } = readPerformanceEndpointDescriptor(path)!;
  const accepted = Promise.withResolvers<Socket>();
  const emit = Server.prototype.emit;
  const observe = spyOn(Server.prototype, "emit").mockImplementation(function (
    this: Server,
    event: string | symbol,
    ...args: unknown[]
  ) {
    const socket = args[0];
    if (event === "connection" && socket instanceof Socket && socket.localPort === port) accepted.resolve(socket);
    return emit.call(this, event, ...args);
  });
  const client = new Socket({ allowHalfOpen: true });
  client.on("error", () => {});
  client.resume();
  let deadline: ReturnType<typeof setTimeout> | undefined;
  try {
    // Observe the accepted server socket before the endpoint's idle timeout can close it.
    const elapsed = new Promise<null>((resolve) => {
      deadline = setTimeout(() => resolve(null), 1_000);
    });
    client.connect(port, "127.0.0.1");
    const serverSocket = await Promise.race([accepted.promise, elapsed]);
    if (!serverSocket) throw new Error("The diagnostics endpoint did not accept the connection.");
    const closed = new Promise<string>((resolve) => serverSocket.once("close", () => resolve("closed")));
    const ended = new Promise<void>((resolve) => client.once("end", resolve));
    // A half-open client may remain writable after the local server has rejected it.
    client.write("x".repeat(512));
    await Promise.race([ended, closed, elapsed]);
    client.write("x".repeat(512));
    expect(await Promise.race([closed, elapsed])).toBe("closed");
    expect(reads).toBe(0);
  } finally {
    clearTimeout(deadline);
    observe.mockRestore();
    client.destroy();
    await endpoint.close();
  }
});
