import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { rename } from "node:fs/promises";
import { BUCKETS, type OrderedBatch } from "pstdio-records";
import { numbersFixture } from "./numbers.fixture";

const request = (operationId: string, id?: string) => ({
  projectId: "p",
  extensionId: "example.tasks",
  kind: "ticket",
  prefix: "TK",
  operationId,
  record: { kind: "task", value: { title: operationId, body: "hello" } },
  ...(id && { id }),
});

test("resource allocation creates one durable mixed-owner group and replays IDs before generating targets", async () => {
  const f = await numbersFixture("a");
  try {
    const first = await f.services.core.resourceNumbers.allocate(request("one"));
    expect(first).toMatchObject({ kind: "ticket", shorthand: "TK-1", aliases: [] });
    expect((await f.services.records.forOwner(f.owner).get(first.id))?.value).toEqual({ title: "one", body: "hello" });
    await f.withReplica(() => {});
    expect(await f.services.core.resourceNumbers.allocate(request("one"))).toEqual(first);
    await expect(
      f.services.core.resourceNumbers.allocate({
        ...request("one"),
        record: { kind: "task", value: { title: "changed", body: "hello" } },
      }),
    ).rejects.toThrow("operation_id_reused");
    const batch = await f.services.core.resourceNumbers.allocateMany({
      projectId: "p",
      extensionId: "example.tasks",
      kind: "ticket",
      prefix: "TK",
      operationId: "batch",
      records: [request("second").record, request("third").record].map((record) => ({ record })),
    });
    expect(batch.map((identity) => identity.shorthand)).toEqual(["TK-2", "TK-3"]);
    expect(
      await f.services.core.resourceNumbers.identityMany({
        projectId: "p",
        extensionId: "example.tasks",
        kind: "ticket",
        ids: batch.map((value) => value.id),
      }),
    ).toEqual(batch);
    expect(
      await f.services.core.resourceNumbers.resourceItem({
        projectId: "p",
        extensionId: "example.tasks",
        kind: "ticket",
        id: first.id,
      }),
    ).toEqual({ ownerId: "example.tasks", kind: "task", id: first.id });
  } finally {
    await f.close();
  }
});

test("a failed number write rolls back its initial record, floor and operation receipt", async () => {
  const f = await numbersFixture("a");
  try {
    const db = new Database(f.path);
    db.exec(
      "CREATE TRIGGER reject_number BEFORE INSERT ON items WHEN NEW.kind = 'core/resource-number' BEGIN SELECT RAISE(FAIL, 'reject number'); END",
    );
    await expect(f.services.core.resourceNumbers.allocate(request("fail", "chosen"))).rejects.toThrow("reject number");
    db.exec("DROP TRIGGER reject_number");
    db.close();
    expect(await f.services.records.forOwner(f.owner).get("chosen")).toBeUndefined();
    expect(await f.services.records.forOwner(f.owner).outcome("fail")).toBeUndefined();
    expect((await f.services.core.resourceNumbers.allocate(request("fail", "chosen"))).shorthand).toBe("TK-1");
  } finally {
    await f.close();
  }
});

test("allocation metadata preserves replay after bounded terminal receipts are evicted", async () => {
  const f = await numbersFixture("a");
  try {
    const original = await f.services.core.resourceNumbers.allocate(request("retained"));
    await f.withReplica((replica) =>
      replica.store.commit({
        outcomes: Array.from({ length: 10_001 }, (_, n) => ({
          save: `later-${n}`,
          status: "synced",
          detail: { status: "synced" },
        })),
      }),
    );
    expect(await f.services.records.forOwner(f.owner).outcome("retained")).toBeUndefined();
    expect(await f.services.core.resourceNumbers.allocate(request("retained"))).toEqual(original);
    await expect(f.services.core.resourceNumbers.allocate({ ...request("retained"), id: "different" })).rejects.toThrow(
      "operation_id_reused",
    );
  } finally {
    await f.close();
  }
});

test("relay order renumbers offline collisions and retains alias and floor after cold state adoption", async () => {
  const a = await numbersFixture("a", true),
    b = await numbersFixture("b", true),
    c = await numbersFixture("c", true);
  try {
    const first = await a.services.core.resourceNumbers.allocate(request("a", "a"));
    const second = await b.services.core.resourceNumbers.allocate(request("b", "b"));
    expect([first.shorthand, second.shorthand]).toEqual(["TK-1", "TK-1"]);
    const batches: OrderedBatch[] = [
      { seq: 1, ...(await a.capture()) },
      { seq: 2, ...(await b.capture()) },
    ];
    for (const f of [a, b]) await f.withReplica((replica) => replica.applyBatches(batches));
    expect(a.renumbered).toEqual([]);
    expect(b.renumbered).toEqual([
      {
        resource: { projectId: "p", extensionId: "example.tasks", type: "ticket", id: "b" },
        previousShorthand: "TK-1",
        shorthand: "TK-2",
      },
    ]);
    const identity = await b.services.core.resourceNumbers.identity({ ...request("lookup"), id: "b" });
    expect(identity).toEqual({ id: "b", kind: "ticket", shorthand: "TK-2", aliases: ["TK-1"] });
    expect(await b.services.core.resourceNumbers.allocate(request("b", "b"))).toEqual(identity!);
    expect(
      (await a.services.core.resourceNumbers.findByShorthand({ ...request("lookup"), shorthand: "TK-1" })).map(
        (row) => row.id,
      ),
    ).toEqual(["a", "b"]);
    await a.services.records
      .forOwner(a.owner)
      .commit({ operationId: "delete-a", edits: [{ id: "a", kind: "task", delete: true }] });
    const deletion = { seq: 3, ...(await a.capture()) };
    for (const f of [a, b]) await f.withReplica((replica) => replica.applyBatches([deletion]));
    const state = await a.withReplica((replica) => ({
      meta: replica.meta(),
      records: Array.from({ length: BUCKETS }, (_, bucket) => replica.pageRecords(bucket)).flat(),
    }));
    await c.withReplica((replica) =>
      replica.adopt({
        buckets: Array.from({ length: BUCKETS }, (_, n) => n),
        records: state.records,
        upToSeq: state.meta.appliedSeq,
        upToPos: state.meta.appliedPos,
        epoch: state.meta.epoch,
        manifest: "number-state",
        pages: {},
        devices: state.meta.devices,
      }),
    );
    expect(c.renumbered).toEqual([]);
    expect(b.renumbered).toHaveLength(1);
    expect((await c.services.core.resourceNumbers.allocate(request("c", "c"))).shorthand).toBe("TK-3");
    expect(await c.services.core.resourceNumbers.identity({ ...request("lookup"), id: "a" })).toBeNull();
    expect(
      (await c.services.core.resourceNumbers.findByShorthand({ ...request("lookup"), shorthand: "TK-1" })).map(
        (row) => row.id,
      ),
    ).toEqual(["b"]);
  } finally {
    await Promise.all([a.close(), b.close(), c.close()]);
  }
});

test("a conflicting offline prefix claim refuses the whole group while later relay work progresses", async () => {
  const a = await numbersFixture("a", true),
    b = await numbersFixture("b", true);
  try {
    await a.services.core.resourceNumbers.allocate(request("a", "a"));
    await b.services.core.resourceNumbers.allocate({ ...request("b", "b"), kind: "issue" });
    const batches: OrderedBatch[] = [
      { seq: 1, ...(await a.capture()) },
      { seq: 2, ...(await b.capture()) },
    ];
    for (const f of [a, b]) await f.withReplica((replica) => replica.applyBatches(batches));
    expect(await b.services.records.forOwner(b.owner).get("b")).toBeUndefined();
    expect(await b.services.records.forOwner(b.owner).outcome("b")).toMatchObject({ state: "refused" });
    await b.withReplica((replica) => {
      expect(replica.meta().appliedSeq).toBe(2);
      expect(replica.pendingCount()).toBe(0);
    });
    await expect(b.services.core.resourceNumbers.allocate({ ...request("b", "b"), kind: "issue" })).rejects.toThrow(
      "resource_allocation_refused",
    );
    expect((await a.services.core.resourceNumbers.allocate(request("next", "next"))).shorthand).toBe("TK-2");
  } finally {
    await Promise.all([a.close(), b.close()]);
  }
});

test("an atomic import can allocate and replay a full linked group with a large document", async () => {
  const f = await numbersFixture("a");
  try {
    const body = "文".repeat(450000);
    const records = Array.from({ length: 1000 }, (_, i) => ({
      id: `ticket-${1000 - i}`,
      record: { kind: "task", value: { title: String(i), body: i === 0 ? body : "" } },
    }));
    const input = {
      projectId: "p",
      extensionId: "example.tasks",
      kind: "ticket",
      prefix: "TK",
      operationId: "full",
      records,
    };
    const service = f.services.core.resourceNumbers;
    await expect(service.allocateMany({ ...input, records: [...records, records[0]!] })).rejects.toThrow("1000");
    const ids = await service.allocateMany(input);
    expect(ids).toHaveLength(1000);
    expect(ids[0]).toMatchObject({ id: "ticket-1000", shorthand: "TK-1" });
    expect(ids.at(-1)).toMatchObject({ id: "ticket-1", shorthand: "TK-1000" });
    expect((await f.services.records.forOwner(f.owner).get(ids[0]!.id))?.value.body).toBe(body);
    expect(await service.allocateMany(input)).toEqual(ids);
    expect((await service.allocate(request("next"))).shorthand).toBe("TK-1001");
  } finally {
    await f.close();
  }
});

test("resolving a board number does not open the backing collaborative document", async () => {
  const f = await numbersFixture("a");
  try {
    const service = f.services.core.resourceNumbers;
    const item = await service.allocate(request("title"));
    const documents = `${f.path}.documents`;
    const offline = `${documents}-offline`;
    await rename(documents, offline);
    try {
      const lookup = { projectId: "p", extensionId: "example.tasks", kind: "ticket" };
      expect(await service.identityMany({ ...lookup, ids: [item.id] })).toEqual([item]);
      expect(await service.findByShorthand({ ...lookup, shorthand: item.shorthand })).toEqual([item]);
      expect(await service.resourceItem({ ...lookup, id: item.id })).toMatchObject({ kind: "task", id: item.id });
      await expect(f.services.records.forOwner(f.owner).get(item.id)).rejects.toThrow();
    } finally {
      await rename(offline, documents);
    }
    expect((await f.services.records.forOwner(f.owner).get(item.id))?.value.body).toBe("hello");
  } finally {
    await f.close();
  }
});
