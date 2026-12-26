import { expect, test } from "bun:test";
import type { OrderedBatch } from "pstdio-records";
import { numbersFixture } from "./numbers.fixture";

const scope = { projectId: "p", extensionId: "example.tasks", kind: "ticket" };
const allocation = (id: string) => ({
  ...scope,
  id,
  operationId: id,
  prefix: "TK",
  record: { kind: "task", value: {} },
});

test.each([
  false,
  true,
])("plain offline allocations follow relay order on all devices (existing prefix=%p)", async (seed) => {
  const [a, b, c] = await Promise.all([
    numbersFixture("a", true),
    numbersFixture("b", true),
    numbersFixture("c", true),
  ]);
  const devices = [a, b, c];
  const apply = async (batches: OrderedBatch[]) => {
    for (const device of devices) await device.withReplica((replica) => replica.applyBatches(batches));
  };
  try {
    let seq = 0;
    if (seed) {
      await a.services.core.resourceNumbers.allocate(allocation("seed"));
      await apply([{ seq: ++seq, ...(await a.capture()) }]);
    }
    const first = await a.services.core.resourceNumbers.allocate(allocation("z"));
    const second = await b.services.core.resourceNumbers.allocate(allocation("a"));
    expect(second.shorthand).toBe(first.shorthand);
    const winner = { seq: ++seq, ...(await a.capture()) };
    const delayed = { seq: ++seq, ...(await b.capture()) };
    await apply([winner]);
    await apply([delayed]);
    for (const device of devices) {
      const numbers = device.services.core.resourceNumbers;
      expect(await numbers.identity({ ...scope, id: "z" })).toEqual(first);
      expect(await numbers.identity({ ...scope, id: "a" })).toMatchObject({
        shorthand: seed ? "TK-3" : "TK-2",
        aliases: [first.shorthand],
      });
      const matches = await numbers.findByShorthand({ ...scope, shorthand: first.shorthand });
      expect(matches.map((item) => item.id)).toEqual(["z", "a"]);
      expect((await device.services.records.forOwner(device.owner).get("a"))?.value).toEqual({});
    }
    expect((await c.services.core.resourceNumbers.allocate(allocation("next"))).shorthand).toBe(seed ? "TK-4" : "TK-3");
  } finally {
    await Promise.all(devices.map((device) => device.close()));
  }
});

test.each([
  "conditional",
  "user conflict",
  "foreign prefix",
])("plain allocation rejects the whole group on %s", async (scenario) => {
  const a = await numbersFixture("a", true);
  const b = await numbersFixture("b", true);
  try {
    await a.services.core.resourceNumbers.allocate(allocation("winner"));
    const request = allocation("loser");
    if (scenario === "user conflict") {
      await a.services.records.forOwner(a.owner).commit({
        operationId: "existing",
        edits: [{ id: "loser", kind: "task", replace: { title: "first" } }],
      });
      request.record.value = { title: "second" };
    }
    const first = { seq: 1, ...(await a.capture()) };
    if (scenario === "foreign prefix") request.kind = "issue";
    await b.services.core.resourceNumbers.allocate(request);
    const second = { seq: 2, ...(await b.capture()) };
    if (scenario === "conditional") second.saves[0]!.conditional = true;
    await b.withReplica((replica) => replica.applyBatches([first, second]));
    const records = b.services.records.forOwner(b.owner);
    expect(await records.outcome("loser")).toMatchObject({ state: "refused" });
    expect((await records.get("loser"))?.value).toEqual(scenario === "user conflict" ? { title: "first" } : undefined);
    expect(await b.services.core.resourceNumbers.identity({ ...scope, id: "loser" })).toBeNull();
    expect((await b.services.core.resourceNumbers.allocate(allocation("next"))).shorthand).toBe("TK-2");
  } finally {
    await Promise.all([a.close(), b.close()]);
  }
});

test("an offline batch keeps all plain items and replays its reassigned numbers in order", async () => {
  const a = await numbersFixture("a", true);
  const b = await numbersFixture("b", true);
  try {
    await a.services.core.resourceNumbers.allocate(allocation("winner"));
    const request = {
      ...scope,
      prefix: "TK",
      operationId: "group",
      records: ["one", "two"].map((id) => ({ id, record: { kind: "task", value: { title: id } } })),
    };
    const local = await b.services.core.resourceNumbers.allocateMany(request);
    expect(local.map((item) => item.shorthand)).toEqual(["TK-1", "TK-2"]);
    const first = { seq: 1, ...(await a.capture()) };
    const second = { seq: 2, ...(await b.capture()) };
    await b.withReplica((replica) => replica.applyBatches([first, second]));
    expect(await b.services.core.resourceNumbers.allocateMany(request)).toMatchObject([
      { id: "one", shorthand: "TK-2", aliases: ["TK-1"] },
      { id: "two", shorthand: "TK-3", aliases: ["TK-2"] },
    ]);
    for (const { id, record } of request.records)
      expect((await b.services.records.forOwner(b.owner).get(id))?.value).toEqual(record.value);
    expect((await b.services.core.resourceNumbers.allocate(allocation("next"))).shorthand).toBe("TK-4");
  } finally {
    await Promise.all([a.close(), b.close()]);
  }
});
