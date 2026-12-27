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
