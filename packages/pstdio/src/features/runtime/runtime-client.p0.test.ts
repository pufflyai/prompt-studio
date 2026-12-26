import { describe, expect, test } from "bun:test";
import {
  observeRuntimeShutdown,
  promoteRuntime,
  readRuntimeActivity,
  requestRuntimeShutdown,
  waitForRuntimeExit,
} from "./runtime-client";
import type { RuntimeDescriptor } from "./runtime-descriptor";

const descriptor: RuntimeDescriptor = {
  schemaVersion: 1,
  protocolVersion: 1,
  pid: 1234,
  instanceId: "runtime-one",
  ownerType: "desktop",
  origin: "http://127.0.0.1:43127",
  token: "runtime-secret",
  appVersion: "0.25.2",
  startedAt: "2026-08-06T08:00:00.000Z",
};

describe("runtime client", () => {
  test("reports a disconnected stream so the owner can stop observing a dead runtime", async () => {
    const abort = new AbortController();
    let disconnected = 0;
    await observeRuntimeShutdown(
      descriptor,
      () => {
        throw new Error("Unexpected intentional shutdown");
      },
      async () => {
        throw new Error("Connection refused");
      },
      abort.signal,
      () => {
        disconnected += 1;
        abort.abort();
      },
    );
    expect(disconnected).toBe(1);
  });

  test("stops reconnecting when the attachment is aborted", async () => {
    const abort = new AbortController();
    let requests = 0;
    await observeRuntimeShutdown(
      descriptor,
      () => {
        throw new Error("Unexpected shutdown");
      },
      async () => {
        requests += 1;
        abort.abort();
        return new Response(": keepalive\n\n");
      },
      abort.signal,
    );
    expect(requests).toBe(1);
  });
  test.each(["closed", "failed"])("reconnects a %s control stream until shutdown arrives", async (failure) => {
    let requests = 0;
    let observed = 0;
    await observeRuntimeShutdown(
      descriptor,
      () => {
        observed += 1;
      },
      async () => {
        requests += 1;
        if (requests === 1) {
          if (failure === "failed") throw new Error("connection reset");
          return new Response(": keepalive\n\n");
        }
        return new Response('data: {"type":"intentional_shutdown","instanceId":"runtime-one"}\n\n');
      },
    );
    expect(requests).toBe(2);
    expect(observed).toBe(1);
  });

  test("authenticates promotion and targets the expected instance", async () => {
    let request: Request | undefined;

    await promoteRuntime(descriptor, async (input, init) => {
      request = new Request(input, init);
      return new Response(JSON.stringify({ instanceId: "runtime-one", ownerType: "persistent" }));
    });

    expect(request!.url).toBe("http://127.0.0.1:43127/runtime/promote");
    expect(request!.headers.get("authorization")).toBe("Bearer runtime-secret");
    expect(await request!.json()).toEqual({ instanceId: "runtime-one" });
  });

  test("returns the activity summary when graceful shutdown is refused", async () => {
    const activity = { sessions: [{ id: "s1", label: "Working" }], terminals: [], jobs: [] };
    const result = await requestRuntimeShutdown(
      descriptor,
      false,
      async () => new Response(JSON.stringify({ activity, error: "runtime_active" }), { status: 409 }),
    );

    expect(result).toEqual({ state: "active", activity });
  });

  test("an aborted shutdown request cannot leave a host cleanup waiting on HTTP", async () => {
    const server = Bun.serve({ port: 0, fetch: () => new Response(null, { status: 202 }) });
    try {
      const result = await requestRuntimeShutdown(
        { ...descriptor, origin: server.url.origin as typeof descriptor.origin },
        true,
        undefined,
        AbortSignal.abort(),
      );
      expect(result).toEqual({ state: "failed" });
    } finally {
      await server.stop(true);
    }
  });

  test("reads activity with descriptor bearer authentication", async () => {
    let request: Request | undefined;
    const activity = { sessions: [], terminals: [{ id: "t1", label: "Shell" }], jobs: [] };

    const result = await readRuntimeActivity(descriptor, async (input, init) => {
      request = new Request(input, init);
      return Response.json(activity);
    });

    expect(request!.url).toBe("http://127.0.0.1:43127/runtime/activity");
    expect(request!.headers.get("authorization")).toBe("Bearer runtime-secret");
    expect(result).toEqual(activity);
  });

  test("observes an intentional shutdown only for the matching runtime instance", async () => {
    let observed = false;
    const body = [
      'event: intentional_shutdown\ndata: {"type":"intentional_shutdown","instanceId":"replacement"}\n\n',
      'event: intentional_shutdown\ndata: {"type":"intentional_shutdown","instanceId":"runtime-one"}\n\n',
    ].join("");

    await observeRuntimeShutdown(
      descriptor,
      () => {
        observed = true;
      },
      async () => new Response(body, { headers: { "content-type": "text/event-stream" } }),
    );

    expect(observed).toBe(true);
  });

  test("waits without a timeout for both process exit and matching descriptor removal", async () => {
    const observations = [
      { pidAlive: true, current: descriptor },
      { pidAlive: false, current: descriptor },
      { pidAlive: false, current: null },
    ];
    let sleeps = 0;
    let observationIndex = 0;

    await waitForRuntimeExit("/tmp/runtime.json", descriptor, {
      isPidAlive: () => observations[observationIndex++]!.pidAlive,
      readDescriptor: () => observations[observationIndex]!.current,
      sleep: async () => {
        sleeps += 1;
      },
    });

    expect(sleeps).toBe(2);
  });
});

test("passes runtime consent back without authorizing an unconditional shutdown", async () => {
  const activity = { sessions: [{ id: "s", label: "Session" }], terminals: [], jobs: [] };
  const first = await requestRuntimeShutdown(descriptor, false, async () =>
    Response.json({ error: "runtime_active", activity, confirmation: "generation" }, { status: 409 }),
  );
  if (first.state !== "active") throw new Error("Expected active work");
  let body: unknown;
  await requestRuntimeShutdown(
    descriptor,
    false,
    async (_, init) => {
      body = JSON.parse(String(init?.body));
      return new Response(null, { status: 202 });
    },
    undefined,
    first.confirmation,
  );
  expect(body).toEqual({ instanceId: descriptor.instanceId, force: false, confirmation: "generation" });
});
