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

test("live values go on after a failed call, and a view that only listens joins", async () => {
  const calls: unknown[] = [];
  const failures = [true, false, true, false];
  const host = {
    call: async (_method: string, params: { values: unknown }) => {
      calls.push(params.values);
      await Bun.sleep(0);
      if (failures.shift()) throw new Error("Connection lost");
    },
    onEvent: () => () => {},
  } as unknown as GuestHost;
  const live = createWebviewControlsClient(host, "owner").live({ kind: "view", id: "properties" }, () => {});
  live.show({ x: 1 });
  live.show({ x: 2 });
  await Bun.sleep(5);
  expect(calls).toEqual([{ x: 1 }, { x: 2 }]);
  live.show({ x: 3 });
  await Bun.sleep(5);
  live.show({ x: 3 });
  await Bun.sleep(5);
  expect(calls.slice(2)).toEqual([{ x: 3 }, { x: 3 }]);

  calls.length = 0;
  createWebviewControlsClient(host, "owner").live({ kind: "view", id: "properties" }, () => {});
  await Bun.sleep(0);
  expect(calls).toEqual([{}]);
});
