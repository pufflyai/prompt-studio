import { expect, mock, test } from "bun:test";
import { createHostEventPublisher } from "pst-extensions/bridge/host";
import { createFrameLive } from "./use-resource-live";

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
