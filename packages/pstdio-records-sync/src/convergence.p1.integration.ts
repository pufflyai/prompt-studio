import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { between, LocalOrderer, textEdit } from "pstdio-records";
import { openCluster, recordsFixture, until } from "./relay.fixture";

setDefaultTimeout(60_000);
const fixture = recordsFixture();
beforeAll(() => fixture.initialize());
afterAll(() => fixture.close());
const value = (cluster: Awaited<ReturnType<typeof openCluster>>, device: number, id: string) =>
  cluster.devices[device]!.replica.store.get(id)?.val;

test("three real relay devices merge independent paths, refuse stale atomic groups, and retain deletes", async () => {
  const cluster = await openCluster(fixture);
  const [a, b, c] = cluster.devices;
  try {
    a!.replica.saveValue("ticket", "test/ticket", { title: "original", priority: 1, status: "open" });
    await cluster.settle();
    await b!.link.disconnect();
    b!.replica.save([{ id: "ticket", kind: "test/ticket", set: { "/title": "offline", "/assignee": "Bob" } }]);
    a!.replica.save([{ id: "ticket", kind: "test/ticket", set: { "/title": "current" } }]);
    c!.replica.save([{ id: "ticket", kind: "test/ticket", set: { "/priority": 2 } }]);
    await Promise.all([a!.link.synchronize(), c!.link.synchronize()]);
    await b!.link.connect();
    await cluster.settle();
    for (let index = 0; index < 3; index++)
      expect(value(cluster, index, "ticket")).toMatchObject({ title: "current", priority: 2, assignee: "Bob" });

    await b!.link.disconnect();
    const stale = b!.replica.save(
      [{ id: "ticket", kind: "test/ticket", set: { "/title": "conditional", "/priority": 9 } }],
      { conditional: true },
    );
    a!.replica.save([{ id: "ticket", kind: "test/ticket", set: { "/title": "newer" } }]);
    await a!.link.synchronize();
    await b!.link.connect();
    await cluster.settle();
    expect(await b!.replica.outcome(stale.id)).toMatchObject({ status: "refused" });
    for (let index = 0; index < 3; index++)
      expect(value(cluster, index, "ticket")).toMatchObject({ title: "newer", priority: 2 });

    await b!.link.disconnect();
    b!.replica.save([{ id: "ticket", kind: "test/ticket", set: { "/title": "edit after delete" } }]);
    a!.replica.save([{ id: "ticket", kind: "test/ticket", del: true }]);
    await a!.link.synchronize();
    await b!.link.connect();
    await cluster.settle();
    expect(cluster.devices.every(({ replica }) => replica.store.get("ticket")?.vdeleted)).toBe(true);
    expect(cluster.errors).toEqual([]);
  } finally {
    await cluster.close();
  }
});

test("text, positions, refs, live atomic groups, and folded offline saves converge", async () => {
  const cluster = await openCluster(fixture, 2);
  const [a, b] = cluster.devices;
  try {
    a!.replica.saveValue("note", "test/ticket", { body: "hello world", priority: 0 });
    a!.replica.saveValue("peer", "test/ticket", { priority: 0 });
    await cluster.settle();
    await b!.link.disconnect();
    a!.replica.save([
      {
        id: "note",
        kind: "test/ticket",
        text: { "/body": textEdit(a!.replica.textState("note", "/body"), "hello brave world", 1001) },
      },
    ]);
    b!.replica.save([
      {
        id: "note",
        kind: "test/ticket",
        text: { "/body": textEdit(b!.replica.textState("note", "/body"), "hello world!", 2002) },
      },
    ]);
    await b!.link.connect();
    await cluster.settle();
    expect(value(cluster, 0, "note")?.body).toBe("hello brave world!");
    expect(value(cluster, 1, "note")?.body).toBe("hello brave world!");

    let torn = false;
    const stop = b!.replica.on(() => {
      if (value(cluster, 1, "note")?.priority !== value(cluster, 1, "peer")?.priority) torn = true;
    });
    for (let index = 1; index <= 25; index++)
      a!.replica.save([
        { id: "note", kind: "test/ticket", set: { "/priority": index } },
        { id: "peer", kind: "test/ticket", set: { "/priority": index } },
      ]);
    await cluster.settle();
    stop();
    expect(torn).toBe(false);
    await b!.link.disconnect();
    for (let index = 0; index < 1000; index++)
      b!.replica.save([{ id: "note", kind: "test/ticket", set: { "/offline": index } }]);
    expect(b!.replica.pendingCount()).toBeLessThan(101);
    const position = between(null, null, "test-device", 1);
    b!.replica.save([
      { id: "note", kind: "test/ticket", set: { "/position": position, "/links": { "related:peer": true } } },
    ]);
    await b!.link.connect();
    await cluster.settle();
    expect(value(cluster, 0, "note")?.offline).toBe(999);
    expect(a!.replica.store.refs("peer", "in")).toEqual([{ src: "note", role: "related", dst: "peer" }]);
    expect(value(cluster, 0, "note")?.position).toBe(value(cluster, 1, "note")?.position);
    expect(cluster.errors).toEqual([]);
  } finally {
    await cluster.close();
  }
});

test("a new device adopts bucket pages and local-only data joins without losing pending edits", async () => {
  const cluster = await openCluster(fixture, 1);
  const a = cluster.devices[0]!;
  try {
    for (let index = 0; index < 20; index++)
      a.replica.saveValue(`item-${index}`, "test/ticket", { title: `remote-${index}`, priority: index });
    await cluster.settle();
    const started = performance.now();
    expect(await a.link.buildLatestState()).toBe(true);
    console.info({ recordsSyncPhase: "state published", elapsedMs: performance.now() - started });
    const b = await cluster.add(false);
    b.replica.orderer = new LocalOrderer();
    b.replica.online = true;
    b.replica.saveValue("local", "test/ticket", { title: "local" });
    b.replica.online = false;
    b.replica.save([{ id: "local", kind: "test/ticket", set: { "/title": "pending survives" } }]);
    b.replica.orderer = b.link;
    await b.link.connect();
    console.info({ recordsSyncPhase: "joining device connected", elapsedMs: performance.now() - started });
    await cluster.settle();
    console.info({ recordsSyncPhase: "joining device settled", elapsedMs: performance.now() - started });
    expect(value(cluster, 0, "local")?.title).toBe("pending survives");
    expect(value(cluster, 1, "item-10")?.title).toBe("remote-10");
    expect(b.replica.meta().manifest).not.toBeNull();
    expect(cluster.errors).toEqual([]);
  } finally {
    await cluster.close();
  }
});

test("seeded three-device edits converge after reconnect with every accepted atomic group", async () => {
  const cluster = await openCluster(fixture);
  let seed = 0x1476;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed;
  };
  try {
    for (let index = 0; index < 15; index++)
      cluster.devices[0]!.replica.saveValue(`item-${index}`, "test/ticket", { left: 0, right: 0 });
    await cluster.settle();
    for (let round = 0; round < 8; round++) {
      const offline = round % 3;
      await cluster.devices[offline]!.link.disconnect();
      for (let index = 0; index < 80; index++) {
        const replica = cluster.devices[random() % 3]!.replica;
        const id = `item-${random() % 15}`;
        const field = random() % 2 ? "/left" : "/right";
        replica.save([{ id, kind: "test/ticket", set: { [field]: round * 80 + index } }]);
        if (index === 40) await Bun.sleep(0);
      }
      if (round % 2) await cluster.restart(offline);
      else await cluster.devices[offline]!.link.connect();
      await cluster.settle();
      if (round % 3 === 0) await cluster.devices[(offline + 1) % 3]!.link.buildLatestState();
    }
    await cluster.settle();
    await until(() => cluster.devices.every(({ replica }) => replica.pendingCount() === 0));
    for (let index = 0; index < 15; index++) {
      expect(value(cluster, 1, `item-${index}`)).toEqual(value(cluster, 0, `item-${index}`));
      expect(value(cluster, 2, `item-${index}`)).toEqual(value(cluster, 0, `item-${index}`));
    }
    expect(cluster.errors).toEqual([]);
  } finally {
    await cluster.close();
  }
});
