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
  expect(updates).not.toHaveBeenCalled();
  expect(await view.state({ x: 1 })).toBe("sent");
  expect(post).toHaveBeenCalledTimes(1);
  receive("end", {});
  expect(updates).toHaveBeenCalledWith({ kind: "unavailable" });
  expect(await view.state(null)).toBe("unavailable");
  view.close();
  expect(post).toHaveBeenCalledTimes(1);
  expect(close).toHaveBeenCalled();
});
