import { afterAll, beforeAll, expect, test } from "bun:test";
import { openCluster, recordsFixture } from "./relay.fixture";

const fixture = recordsFixture();
beforeAll(() => fixture.initialize());
afterAll(() => fixture.close());

test("identical saves and links add no relay updates or remote events", async () => {
  const cluster = await openCluster(fixture, 2);
  try {
    const [source, remote] = cluster.devices;
    source!.replica.saveValue("ticket", "test/ticket", { title: "same", priority: 1 });
    await cluster.settle();
    const before = await cluster.relayHistory();
    let events = 0;
    const off = remote!.replica.on(() => events++);
    const repeated = source!.replica.save([
      { id: "ticket", kind: "test/ticket", set: { "/title": "same", "/priority": 1 } },
    ]);
    expect(repeated.id.endsWith(":noop")).toBe(true);
    const first = source!.replica.save([{ id: "ticket", kind: "test/ticket", set: { "/links/rel:x": true } }]);
    const second = source!.replica.save([{ id: "ticket", kind: "test/ticket", set: { "/links/rel:x": true } }]);
    expect(first.id.endsWith(":noop")).toBe(false);
    expect(second.id.endsWith(":noop")).toBe(true);
    await cluster.settle();
    off();
    expect((await cluster.relayHistory()).updates).toBe(before.updates + 1);
    expect(events).toBe(1);
    expect(remote!.replica.store.refs("ticket", "out")).toEqual([{ src: "ticket", role: "rel", dst: "x" }]);
    expect(cluster.errors).toEqual([]);
  } finally {
    await cluster.close();
  }
}, 60_000);
