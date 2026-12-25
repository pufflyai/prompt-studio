import { expect, test } from "bun:test";
import { getRuntimeCollections } from "./collections";
import { connectDashboardSync } from "./dashboard-sync";

test("the first workbench observes one already running sync and reconnects without a second stream", async () => {
  const connection = { baseUrl: "http://dashboard-startup", token: "" };
  const owner = getRuntimeCollections(connection);
  let callbacks: Parameters<typeof import("./sync-client").startSync>[1];
  let closed = 0;
  const sync = connectDashboardSync(connection, (_url, input) => {
    callbacks = input;
    expect(owner.getWriter("projects")).toBeDefined();
    return {
      connected: false,
      close: () => {
        closed++;
      },
    };
  });
  callbacks?.onConnected?.();
  expect(owner.isInitialCollectionsSyncComplete()).toBe(true);
  callbacks?.onDisconnected?.();
  expect(sync.getSnapshot()).toBe(false);
  const changes: boolean[] = [];
  const stop = sync.subscribe(() => changes.push(sync.getSnapshot()));
  callbacks?.onConnected?.();
  callbacks?.onConnected?.();
  callbacks?.onConnectionLost?.();
  stop();
  callbacks?.onConnected?.();
  expect(changes).toEqual([true, false]);
  await sync.dispose();
  expect(closed).toBe(1);
  expect(owner.isDisposed()).toBe(true);
});
