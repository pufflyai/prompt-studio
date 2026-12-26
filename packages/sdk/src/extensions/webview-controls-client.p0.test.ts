import { expect, test } from "bun:test";
import type { GuestHost } from "./guest-host";
import { createWebviewControlsClient } from "./webview-controls-client";

test("live values skip to the newest while the host is busy, and close clears them", async () => {
  const calls: unknown[] = [];
  let release = () => {};
  let listener = (_payload: unknown) => {};
  const host = {
    call: (_method: string, params: { values: unknown }) => {
      calls.push(params.values);
      return new Promise<void>((resolve) => {
        release = resolve;
      });
    },
    onEvent: (_scope: string, next: typeof listener) => {
      listener = next;
      return () => {};
    },
  } as unknown as GuestHost;
  const edits: unknown[] = [];
  const live = createWebviewControlsClient(host, "owner").live({ kind: "view", id: "properties" }, (next) => {
    edits.push(next);
  });
  live.show({ x: 1 });
  live.show({ x: 2 });
  live.show({ x: 3 });
  expect(calls).toEqual([{ x: 1 }]);
  release();
  await Bun.sleep(0);
  expect(calls).toEqual([{ x: 1 }, { x: 3 }]);

  listener({ view: "owner.view.other", edits: { x: 8 } });
  listener({ view: "owner.view.properties", edits: { x: 4 } });
  expect(edits).toEqual([{ x: 4 }]);

  live.close();
  release();
  await Bun.sleep(0);
  expect(calls.at(-1)).toEqual({});
});
