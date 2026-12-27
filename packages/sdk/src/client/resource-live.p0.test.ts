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
