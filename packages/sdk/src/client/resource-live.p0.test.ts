import { expect, mock, test } from "bun:test";
import { createResourceLiveClient } from "./resource-live";

test("a live view keeps a private posting token and drops offline events without replay", async () => {
  const close = mock(() => {});
  const post = mock(async () => "sent");
  const updates = mock(() => {});
  let receive!: (event: string, data: unknown) => void;
  const client = createResourceLiveClient(
    post as never,
    {
      subscribe: (_input: unknown, listener: { onEvent: typeof receive }) => {
        receive = listener.onEvent;
        return { close };
      },
    } as never,
  );
  const view = client.open<{ x: number }, { pulse: { id: string } }>({
    visible: true,
    resource: { projectId: "project", type: "board", id: "board", extensionId: "tools.board" },
    onUpdate: updates,
  });
  expect(await view.event("pulse", { id: "offline" })).toBe("unavailable");
  receive("live_ready", { token: "secret", viewId: "first" });
  expect(updates).toHaveBeenCalledWith({ kind: "ready", viewId: "first" });
  expect(await view.state({ x: 1 })).toBe("sent");
  expect(post).toHaveBeenCalledTimes(1);
  receive("end", {});
  expect(updates).toHaveBeenCalledWith({ kind: "unavailable" });
  expect(await view.state(null)).toBe("unavailable");
  view.close();
  expect(post).toHaveBeenCalledTimes(1);
  expect(close).toHaveBeenCalled();
});

test("rapid input retains only one replaceable value while an ordinary save runs", async () => {
  const gate = Promise.withResolvers<void>();
  const sent: unknown[] = [];
  const post = async (path: string, options: { body: unknown }) => {
    sent.push(options.body);
    if (path.endsWith("resource-live")) await gate.promise;
    return "sent";
  };
  let receive!: (event: string, data: unknown) => void;
  const client = createResourceLiveClient(
    post as never,
    {
      subscribe: (_: unknown, listener: { onEvent: typeof receive }) => {
        receive = listener.onEvent;
        return { close() {} };
      },
    } as never,
  );
  const view = client.open<{ x: number }, { pulse: { x: number } }>({
    visible: true,
    resource: { projectId: "project", type: "board", id: "board", extensionId: "tools.board" },
    onUpdate: (update) => {
      if (update.kind === "event" && update.name === "pulse") {
        const position: number = update.value.x;
        expect(position).toBe(1);
      }
    },
  });
  receive("live_ready", { token: "secret", viewId: "view" });
  const pending = Array.from({ length: 100 }, (_, x) => view.state({ x }));
  expect(sent).toHaveLength(1);
  expect(await view.event("pulse", { x: 1 })).toBe("limited");
  expect(await post("save", { body: "record" })).toBe("sent");
  gate.resolve();
  await Promise.all(pending);
  expect(sent).toHaveLength(3);
  expect(sent[2]).toMatchObject({ message: { kind: "state", value: { x: 99 } } });
  view.close();
});

test("many live views share two HTTP slots and abort on replacement or disposal", async () => {
  const signals: AbortSignal[] = [];
  const { createRequest } = await import("./request");
  const request = createRequest({
    baseUrl: "http://localhost",
    fetch: (async (url: string, init: RequestInit) => {
      if (String(url).endsWith("/save")) return Response.json("saved");
      const signal = init.signal!;
      signals.push(signal);
      return new Promise<Response>((_, reject) => signal.addEventListener("abort", () => reject(signal.reason)));
    }) as typeof fetch,
  });
  const listeners: Array<(event: string, data: unknown) => void> = [];
  const client = createResourceLiveClient(request, {
    subscribe: (_: unknown, listener: { onEvent: (event: string, data: unknown) => void }) => {
      listeners.push(listener.onEvent);
      return { close() {} };
    },
  } as never);
  const views = Array.from({ length: 9 }, (_, i) => {
    const view = client.open({
      visible: true,
      resource: { projectId: "project", type: "board", id: String(i), extensionId: "tools.board" },
      onUpdate: () => {},
    });
    listeners[i]!("live_ready", { token: String(i), viewId: String(i) });
    return view;
  });
  const pending = views.map((view) => view.event("pulse", { id: "one" }));
  expect(signals).toHaveLength(2);
  expect(await request("/save", { method: "POST" })).toBe("saved");
  listeners[0]!("live_ready", { token: "replacement", viewId: "new" });
  expect(signals[0]?.aborted).toBe(true);
  pending.push(views[0]!.state(null));
  expect(signals).toHaveLength(3);
  expect(await views[0]!.state({ label: "a".repeat(513) })).toBe("invalid");
  for (const view of views) view.close();
  expect(signals.every((signal) => signal.aborted)).toBe(true);
  expect(await Promise.all(pending)).not.toContain("sent");
});

test("stalled live requests time out and release both slots for queued state", async () => {
  const { createRequest } = await import("./request");
  let calls = 0;
  const request = createRequest({
    baseUrl: "http://localhost",
    fetch: (async (_url: string, init: RequestInit) => {
      if (++calls > 2) return Response.json("sent");
      const signal = init.signal!;
      return new Promise<Response>((_, reject) => signal.addEventListener("abort", () => reject(signal.reason)));
    }) as typeof fetch,
  });
  let receive!: (event: string, data: unknown) => void;
  const client = createResourceLiveClient(request, {
    subscribe: (_: unknown, listener: { onEvent: typeof receive }) => {
      receive = listener.onEvent;
      return { close() {} };
    },
  } as never);
  const views = ["a", "b", "c"].map((id) => {
    const view = client.open({
      visible: true,
      resource: { projectId: "project", type: "board", id, extensionId: "tools.board" },
      onUpdate: () => {},
    });
    receive("live_ready", { token: id, viewId: id });
    return view;
  });
  try {
    const pending = views.map((view) => view.state({ x: 1 }));
    expect(calls).toBe(2);
    expect(await Promise.all(pending)).toEqual(["unavailable", "unavailable", "sent"]);
  } finally {
    for (const view of views) view.close();
  }
});

test("state flows before the first acknowledgement and pressure retains a clear then the latest position", async () => {
  const full = Promise.withResolvers<void>();
  const frames: { id: number; message: { value: unknown } }[] = [];
  let release = () => {};
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(req, host) {
      if (!host.upgrade(req, { headers: { "sec-websocket-protocol": "pstdio" } }))
        return new Response(null, { status: 403 });
    },
    websocket: {
      message(ws, data) {
        const frame = JSON.parse(String(data));
        frames.push(frame);
        const ack = (id: number) => ws.send(JSON.stringify({ id, result: "sent" }));
        if (frames.length === 12) {
          release = () => {
            for (const item of frames) ack(item.id);
          };
          full.resolve();
        } else if (frames.length > 12) ack(frame.id);
      },
    },
  });
  const { liveStateSocket } = await import("./live-state-socket");
  const stream = liveStateSocket({ baseUrl: server.url.origin }, "board", "token", () => {});
  try {
    expect(await stream.ready).toBe(true);
    const sent = Array.from({ length: 20 }, (_, x) => stream.state({ x }));
    sent.push(stream.state(null), stream.state({ x: 21 }), stream.state({ x: 22 }));
    await full.promise;
    expect(frames).toHaveLength(12);
    release();
    expect((await Promise.all(sent)).filter((result) => result === "sent")).toHaveLength(14);
    expect(frames.slice(-2).map((item) => item.message.value)).toEqual([null, { x: 22 }]);
  } finally {
    stream.close();
    await server.stop(true);
  }
});

test("a refused socket upgrade keeps authorized HTTP state and never replays to a closed view", async () => {
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response(null, { status: 403 }) });
  const ready = Promise.withResolvers<void>();
  let receive!: (event: string, data: unknown) => void;
  const post = mock(async () => "sent");
  const client = createResourceLiveClient(
    post as never,
    {
      subscribe: (_: unknown, listener: { onEvent: typeof receive }) => {
        receive = listener.onEvent;
        return { close() {} };
      },
    } as never,
    { baseUrl: server.url.origin },
  );
  const view = client.open({
    visible: true,
    resource: { projectId: "project", type: "board", id: "board", extensionId: "tools.board" },
    onUpdate: (update) => {
      if (update.kind === "ready") ready.resolve();
    },
  });
  try {
    receive("live_ready", { token: "secret", viewId: "view", stateSocket: true });
    await ready.promise;
    expect(await view.state({ x: 4 })).toBe("sent");
    view.close();
    expect(await view.state(null)).toBe("unavailable");
    expect(post).toHaveBeenCalledTimes(1);
  } finally {
    view.close();
    await server.stop(true);
  }
});

test("losing an established socket retires the subscription before HTTP fallback", async () => {
  const lost = Promise.withResolvers<void>();
  const ready = Promise.withResolvers<void>();
  const received: unknown[] = [];
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(req, host) {
      if (!host.upgrade(req, { headers: { "sec-websocket-protocol": "pstdio" } }))
        return new Response(null, { status: 403 });
    },
    websocket: {
      message(ws, data) {
        const frame = JSON.parse(String(data));
        received.push(frame.message.value);
        if (received.length === 1) ws.send(JSON.stringify({ id: frame.id, result: "sent" }));
        else ws.close();
      },
    },
  });
  const close = mock(() => {});
  const listeners: ((event: string, data: unknown) => void)[] = [];
  const posts: unknown[] = [];
  const client = createResourceLiveClient(
    (async (_: string, { body }: { body: unknown }) => {
      posts.push(body);
      return "sent";
    }) as never,
    {
      subscribe: (_: unknown, listener: { onEvent(event: string, data: unknown): void }) => {
        listeners.push(listener.onEvent);
        return { close };
      },
    } as never,
    { baseUrl: server.url.origin },
  );
  const view = client.open({
    visible: true,
    resource: { projectId: "project", type: "board", id: "board", extensionId: "tools.board" },
    onUpdate: (update) => {
      if (update.kind === "ready") ready.resolve();
      if (update.kind === "unavailable") lost.resolve();
    },
  });
  try {
    listeners[0]!("live_ready", { token: "old", viewId: "a", stateSocket: true });
    await ready.promise;
    expect(await view.state({ x: 1 })).toBe("sent");
    expect(await view.state({ x: 2 })).toBe("unavailable");
    await lost.promise;
    expect(close).toHaveBeenCalledTimes(1);
    expect(view.viewId).toBeUndefined();
    expect(await view.state({ x: 3 })).toBe("unavailable");
    await Bun.sleep(5100);
    listeners[1]!("live_ready", { token: "new", viewId: "b", stateSocket: true });
    expect(await view.state({ x: 4 })).toBe("sent");
    expect(posts).toEqual([{ token: "new", message: { kind: "state", value: { x: 4 } } }]);
    expect(received).toEqual([{ x: 1 }, { x: 2 }]);
  } finally {
    view.close();
    await server.stop(true);
  }
}, 10000);
