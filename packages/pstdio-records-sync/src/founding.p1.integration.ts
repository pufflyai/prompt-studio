import { afterAll, beforeAll, expect, test } from "bun:test";
import { LocalOrderer } from "pstdio-records";
import { openCluster, recordsFixture } from "./relay.fixture";

const fixture = recordsFixture();
beforeAll(() => fixture.initialize());
afterAll(() => fixture.close());

test("a fresh device loads a founded state at sequence zero before its first connect completes", async () => {
  const cluster = await openCluster(fixture, 0);
  try {
    const source = await cluster.add(false);
    source.replica.orderer = new LocalOrderer();
    source.replica.online = true;
    source.replica.saveValue("local", "test/ticket", { title: "founded offline" });
    await source.replica.store.durable();
    source.replica.orderer = source.link;
    await source.link.connect();
    expect(source.replica.meta().epoch).toBe(1);
    expect(source.replica.meta().appliedSeq).toBe(0);
    const joined = await cluster.add();
    expect(joined.replica.store.get("local")?.val.title).toBe("founded offline");
    expect(joined.replica.meta().epoch).toBe(1);
    expect(joined.replica.meta().manifest).not.toBeNull();
    expect(cluster.errors).toEqual([]);
  } finally {
    await cluster.close();
  }
}, 60_000);
