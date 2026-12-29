import { expect, mock, test } from "bun:test";
import { createHostEventPublisher } from "pst-extensions/bridge/host";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { createFrameLive, useResourceLive } from "./use-resource-live";

test("destroying or disconnecting a guest disposes its own live view", async () => {
  const events = createHostEventPublisher();
  events.bind(() => {});
  const close = mock(() => {});
  const frame = createFrameLive(
    events,
    { id: "board", type: "board", projectId: "one", extensionId: "tools.board" },
    () =>
      ({ open: () => ({ close, viewId: undefined, state: async () => "sent", event: async () => "sent" }) }) as never,
  );
  const release = frame.bind();
  const id = crypto.randomUUID();
  await frame.request({ operation: "open", id, visible: true });
  events.unbind();
  expect(close).toHaveBeenCalledTimes(1);
  expect(await frame.request({ operation: "send", id, message: { kind: "state", value: null } })).toBe("unavailable");
  events.bind(() => {});
  await frame.request({ operation: "open", id, visible: true });
  release();
  expect(close).toHaveBeenCalledTimes(2);
  events.unbind();
});

test("the frame keeps a binding across rerenders and releases it on resource change", async () => {
  const cleanup = mock(() => {});
  const events = { ...createHostEventPublisher(), onDisconnect: mock(() => cleanup) };
  const Capture = ({ id }: { id: string }) => {
    useResourceLive(events, "one", "tools.board", { id, type: "board", extensionId: "tools.board" });
    return null;
  };
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  let renderer: ReactTestRenderer | undefined;
  try {
    await act(async () => {
      renderer = create(createElement(Capture, { id: "first" }));
    });
    await act(async () => {
      renderer!.update(createElement(Capture, { id: "first" }));
    });
    expect(events.onDisconnect).toHaveBeenCalledTimes(1);
    expect(cleanup).toHaveBeenCalledTimes(0);
    await act(async () => {
      renderer!.update(createElement(Capture, { id: "next" }));
    });
    expect(events.onDisconnect).toHaveBeenCalledTimes(2);
    expect(cleanup).toHaveBeenCalledTimes(1);
  } finally {
    await act(async () => {
      renderer?.unmount();
    });
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
  expect(cleanup).toHaveBeenCalledTimes(2);
});
