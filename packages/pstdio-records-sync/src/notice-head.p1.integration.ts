import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { setImmediate } from "node:timers/promises";
import { createLiveConnection } from "pstdio-sync/relay";
import { openCluster, recordsFixture, until } from "./relay.fixture";
import { RelayTransport } from "./relay-transport";

setDefaultTimeout(60_000);
const fixture = recordsFixture();
beforeAll(() => fixture.initialize());
afterAll(() => fixture.close());

test("unknown heads still read while durable current-head notices avoid redundant relay reads", async () => {
  const cluster = await openCluster(fixture, 2);
  const [a, b] = cluster.devices;
  const lifetime = new AbortController();
  const live = createLiveConnection({
    origin: cluster.server.url.origin,
    projectId: cluster.context.scope.workbenchId,
    access: b!.link.options.access,
    signal: lifetime.signal,
  });
  const fetch = globalThis.fetch;
  let reads = 0;
  let inFlight = 0;
  let last: Parameters<typeof cluster.context.live.changed>[0] | undefined;
  const read = cluster.context.sync.documents.read;
  let address: Parameters<typeof read>[0] | undefined;
  cluster.context.sync.documents.read = (...args) => {
    address = args[0];
    return read(...args);
  };
  const stop = cluster.context.sync.watch((change) => {
    last = change;
  });
  const notice = async (change: Parameters<typeof cluster.context.live.changed>[0]) => {
    const received = Promise.withResolvers<void>();
    const release = live.listen((event) => {
      if (event.type === "changed" && event.lastSequence === change.lastSequence && event.stateId === change.stateId)
        received.resolve();
    });
    cluster.context.live.changed(change);
    await received.promise;
    release();
    await setImmediate();
  };
  try {
    await b!.link.disconnect();
    b!.link = new RelayTransport(b!.replica, { ...b!.link.options, signal: lifetime.signal, live });
    await b!.link.connect();
    await cluster.settle();
    await setImmediate();
    globalThis.fetch = ((input, init) => {
      const address = input instanceof Request ? input.url : String(input);
      if (!address.startsWith(cluster.server.url.origin) || !/\/documents\/[^/]+\/read$/.test(address))
        return fetch(input, init);
      reads++;
      inFlight++;
      return fetch(input, init).finally(() => inFlight--);
    }) as typeof fetch;
    await cluster.settle();
    await until(() => inFlight === 0, "initial relay reads to drain");
    await setImmediate();
    reads = 0;
    // Admission uses this unknown head even when the previous HTTP read found an empty stream.
    await notice({ ...address!, lastSequence: 0, stateId: null });
    expect(reads).toBeGreaterThan(0);

    a!.replica.saveValue("ticket", "test/ticket", { title: "original" });
    await cluster.settle();
    await until(() => inFlight === 0, "new-head relay reads to drain");
    await setImmediate();
    reads = 0;
    await notice(last!);
    expect(reads).toBe(0);

    a!.replica.saveValue("ticket", "test/ticket", { title: "next head" });
    await until(() => b!.replica.store.get("ticket")?.val.title === "next head");
    expect(reads).toBeGreaterThan(0);
    await cluster.settle();
    const previousState = b!.replica.meta().relayStateId;
    expect(await a!.link.buildLatestState()).toBe(true);
    await until(() => b!.replica.meta().relayStateId !== previousState, "new latest-state head");
    expect(b!.replica.store.get("ticket")?.val.title).toBe("next head");
    await b!.link.disconnect();
    a!.replica.saveValue("ticket", "test/ticket", { title: "missed tail" });
    await a!.link.synchronize();
    await b!.link.connect();
    await cluster.settle();
    expect(b!.replica.store.get("ticket")?.val.title).toBe("missed tail");
    expect(cluster.errors).toEqual([]);
  } finally {
    globalThis.fetch = fetch;
    cluster.context.sync.documents.read = read;
    stop();
    lifetime.abort();
    live.close();
    await cluster.close();
  }
});
