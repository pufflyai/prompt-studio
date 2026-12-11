import { expect, test } from "bun:test";
import type { LegacyExtensionStorageApi as ExtensionStorageApi } from "pstdio-api-contracts/extension-host";
import { createMemoryStorage } from "./memory-storage";
import { createMemoryStorageDevices } from "./memory-storage-devices";

const moveTickets = (storage: ExtensionStorageApi) =>
  storage.migrate(1, async (_previous, migration) => {
    await migration.moveCollection("tickets", { keyPrefix: "ticket:" });
  });

test("moveCollection unwraps items into records and the collection API keeps working", async () => {
  const storage = createMemoryStorage();
  const tickets = storage.collection<{ title: string }>("tickets");
  await tickets.put("a", { title: "A" });
  await tickets.put("b", { title: "B" });
  let moved: { moved: number } | undefined;
  await storage.migrate(1, async (_previous, migration) => {
    moved = await migration.moveCollection("tickets", { keyPrefix: "ticket:" });
  });

  expect(moved).toEqual({ moved: 2 });
  expect((await storage.records.read(storage.records.id("ticket:a"))).value).toEqual({ title: "A" });
  expect(await tickets.get("a")).toEqual({ title: "A" });
  await tickets.put("c", { title: "C" });
  expect((await storage.records.read(storage.records.id("ticket:c"))).value).toEqual({ title: "C" });
  expect(await tickets.list()).toEqual([{ title: "A" }, { title: "B" }, { title: "C" }]);
});

test("moveCollection is only valid while its migration runs", async () => {
  const storage = createMemoryStorage();
  let escaped: Parameters<Parameters<ExtensionStorageApi["migrate"]>[1]>[1] | undefined;
  await storage.migrate(1, async (_previous, migration) => {
    escaped = migration;
  });
  expect(() => escaped!.moveCollection("tickets", { keyPrefix: "ticket:" })).toThrow("only valid while");
});

test("an offline device's old-format write after the move ends up on the moved record", async () => {
  const { devices, merge } = await createMemoryStorageDevices();
  const [mover, offline] = devices;
  await mover.collection("tickets").put("a", { title: "A" });
  await merge();

  await moveTickets(mover);
  await offline.collection("tickets").update("a", { title: "A offline" });
  await merge();
  // The offline write was refused at the old address; its author saved it again on the record.
  await merge();

  expect((await mover.records.read(mover.records.id("ticket:a"))).value).toEqual({ title: "A offline" });
  expect(await offline.collection("tickets").get("a")).toEqual({ title: "A offline" });
  expect((await offline.records.read(offline.records.id("ticket:a"))).value).toEqual({ title: "A offline" });
});

test("a move that missed a concurrent edit runs again and keeps the edit", async () => {
  const { devices, merge } = await createMemoryStorageDevices();
  const [editor, mover] = devices;
  await editor.collection("tickets").put("a", { title: "A" });
  await merge();

  // Relay order admits the first device's save first, so the move observed a stale item.
  await editor.collection("tickets").update("a", { title: "A edited" });
  await moveTickets(mover);
  await merge();
  await merge();

  for (const storage of devices) {
    expect((await storage.records.read(storage.records.id("ticket:a"))).value).toEqual({ title: "A edited" });
    expect(await storage.collection("tickets").get("a")).toEqual({ title: "A edited" });
  }
});

test("a key prefix index returns the same pages after the move as the collection index did before", async () => {
  const storage = createMemoryStorage();
  const tickets = storage.collection<{ title: string; rank: number }>("tickets");
  for (const [id, rank] of [
    ["a", 3],
    ["b", 1],
    ["c", 2],
  ] as const)
    await tickets.put(id, { title: id.toUpperCase(), rank });
  const fields = {
    rank: { path: ["rank"], type: "number" as const },
    title: { path: ["title"], type: "string" as const },
  };
  const page = async () =>
    (await storage.records.query({ index: "tickets", limit: 2 })).records.map((record) => record.fields);
  await storage.records.defineIndexes([
    { name: "tickets", collection: "tickets", fields, orderBy: [{ field: "rank", direction: "asc" }] },
  ]);
  const before = await page();

  await moveTickets(storage);
  await storage.records.defineIndexes([
    { name: "tickets", keyPrefix: "ticket:", fields, orderBy: [{ field: "rank", direction: "asc" }] },
  ]);

  expect(before).toEqual([
    { rank: 1, title: "B" },
    { rank: 2, title: "C" },
  ]);
  expect(await page()).toEqual(before);
});

test("list keeps one entry per item when an item stays in place because its target is taken", async () => {
  const storage = createMemoryStorage();
  const tickets = storage.collection<{ title: string }>("tickets");
  await tickets.put("b", { title: "B" });
  await moveTickets(storage);
  // An item that could not move: a record already sits at its target address.
  const legacy = JSON.stringify([...JSON.parse(storage.records.id("x")).slice(0, 2), "collection", "tickets", "a"]);
  await storage.records.commit({
    operationId: crypto.randomUUID(),
    edits: [
      { recordId: legacy, replace: { value: { title: "A in place" }, sortOrder: null } },
      { recordId: storage.records.id("ticket:a"), replace: { title: "Other record" } },
    ],
  });

  expect(await tickets.list()).toEqual([{ title: "A in place" }, { title: "B" }]);
  expect(await tickets.get("a")).toEqual({ title: "A in place" });
});

test("edits a device makes to items it moved itself survive when another device's move wins", async () => {
  const { devices, merge } = await createMemoryStorageDevices();
  const [first, second] = devices;
  await first.collection("tickets").put("a", { title: "A" });
  await merge();
  // Offline from each other: the second device creates two items, then both devices move.
  await second.collection("tickets").put("d", { title: "D" });
  await second.collection("tickets").put("e", { title: "E", status: "open" });
  await moveTickets(first);
  await moveTickets(second);
  const d = await second.records.read(second.records.id("ticket:d"));
  await second.records.commitIfCurrent({
    operationId: crypto.randomUUID(),
    edits: [{ recordId: d.recordId, expectedRevision: d.revision, replace: { title: "D edited" } }],
  });
  const e = await second.records.read(second.records.id("ticket:e"));
  await second.records.commit({
    operationId: crypto.randomUUID(),
    edits: [{ recordId: e.recordId, observedRevision: e.revision, replace: { title: "E edited", status: "open" } }],
  });
  for (let round = 0; round < 4; round++) await merge();

  for (const storage of devices) {
    expect((await storage.records.read(storage.records.id("ticket:a"))).value).toEqual({ title: "A" });
    expect((await storage.records.read(storage.records.id("ticket:d"))).value).toEqual({ title: "D edited" });
    expect((await storage.records.read(storage.records.id("ticket:e"))).value).toEqual({
      title: "E edited",
      status: "open",
    });
    // The item lives at one address: the old-format API sees the moved, edited record.
    expect(await storage.collection("tickets").get("e")).toEqual({ title: "E edited", status: "open" });
    expect(await storage.collection("tickets").list()).toHaveLength(3);
  }
});

test("a refused save is not forwarded onto a record another device recreated after the move", async () => {
  const { devices, merge } = await createMemoryStorageDevices();
  const [first, second] = devices;
  await first.collection("tickets").put("a", { title: "A" });
  await merge();
  await moveTickets(first);
  await merge();
  await merge();
  const a = await first.records.read(first.records.id("ticket:a"));
  await first.records.commit({
    operationId: crypto.randomUUID(),
    edits: [{ recordId: a.recordId, observedRevision: a.revision, deleted: true }],
  });
  const gone = await first.records.read(first.records.id("ticket:a"));
  await first.records.commit({
    operationId: crypto.randomUUID(),
    edits: [{ recordId: gone.recordId, observedRevision: gone.revision, deleted: false, replace: { title: "A new" } }],
  });
  const seen = await second.records.read(second.records.id("ticket:a"));
  await second.records.commitIfCurrent({
    operationId: crypto.randomUUID(),
    edits: [{ recordId: seen.recordId, expectedRevision: seen.revision, replace: { title: "A offline" } }],
  });
  for (let round = 0; round < 4; round++) await merge();

  for (const storage of devices)
    expect((await storage.records.read(storage.records.id("ticket:a"))).value).toEqual({ title: "A new" });
});

test("deleting an item a device moved itself stays deleted when another device's move wins", async () => {
  const { devices, merge } = await createMemoryStorageDevices();
  const [first, second] = devices;
  await first.collection("tickets").put("a", { title: "A" });
  await merge();
  await second.collection("tickets").put("d", { title: "D" });
  await moveTickets(first);
  await moveTickets(second);
  await second.collection("tickets").delete("d");
  for (let round = 0; round < 5; round++) await merge();

  for (const storage of devices) {
    expect(await storage.collection("tickets").get("d")).toBeUndefined();
    expect((await storage.records.read(storage.records.id("ticket:d"))).deleted).not.toBe(false);
  }
});

test("two offline edits to a moved item arrive in the order they were written", async () => {
  const {
    devices: [mover, offline],
    merge,
  } = await createMemoryStorageDevices();
  await mover.collection("tickets").put("a", { title: "Original" });
  await merge();
  await moveTickets(mover);
  await offline.collection("tickets").update("a", { title: "First" });
  await offline.collection("tickets").update("a", { title: "Second" });
  await merge();
  expect(await mover.collection("tickets").get("a")).toEqual({ title: "Second" });
});

test("an offline move never applies its edit to a different item occupying its target", async () => {
  const {
    devices: [online, offline],
    merge,
  } = await createMemoryStorageDevices();
  await online.collection("tickets").put("a", { title: "Original" });
  await merge();
  const id = online.records.id("ticket:a");
  await online.records.commit({
    operationId: crypto.randomUUID(),
    edits: [{ recordId: id, replace: { independent: true } }],
  });
  await moveTickets(offline);
  await offline.records.commit({
    operationId: crypto.randomUUID(),
    edits: [{ recordId: id, set: { "/extra": "Offline" } }],
  });
  for (let round = 0; round < 4; round++) await merge();
  expect((await online.records.read(id)).value).toEqual({ independent: true });
  expect(await online.collection("tickets").get("a")).toEqual({ title: "Original", extra: "Offline" });
});

test("a move keeps the in-sync edit the returning device did not see", async () => {
  const {
    devices: [online, offline],
    merge,
  } = await createMemoryStorageDevices();
  await online.collection("tickets").put("a", { title: "Original" });
  await merge();
  await online.collection("tickets").update("a", { title: "In-sync" });
  await moveTickets(online);
  await offline.collection("tickets").update("a", { title: "Offline" });
  for (let round = 0; round < 3; round++) await merge();
  expect(await online.collection("tickets").get("a")).toEqual({ title: "In-sync" });
});

test("a stranded multi-record save moves its companion edit with it", async () => {
  const {
    devices: [online, offline],
    merge,
  } = await createMemoryStorageDevices();
  await online.collection("tickets").put("a", { title: "Original" });
  await merge();
  await offline.collection("tickets").put("b", { title: "B" });
  await moveTickets(online);
  await moveTickets(offline);
  await offline.records.commit({
    operationId: crypto.randomUUID(),
    edits: [
      { recordId: offline.records.id("ticket:b"), set: { "/title": "Changed" } },
      { recordId: offline.records.id("companion"), replace: { saved: true } },
    ],
  });
  for (let round = 0; round < 4; round++) await merge();
  expect((await online.records.read(online.records.id("companion"))).value).toEqual({ saved: true });
  expect(await online.collection("tickets").get("b")).toEqual({ title: "Changed" });
});

test("the record recreated after a losing move keeps its new lifetime and later edits", async () => {
  const {
    devices: [online, offline],
    merge,
  } = await createMemoryStorageDevices();
  await online.collection("tickets").put("a", { title: "A" });
  await merge();
  await offline.collection("tickets").put("b", { title: "B" });
  await moveTickets(online);
  await moveTickets(offline);
  const tickets = offline.collection("tickets");
  await tickets.delete("b");
  await tickets.put("b", { title: "Recreated" });
  await tickets.update("b", { title: "Final" });
  for (let round = 0; round < 6; round++) await merge();
  expect(await online.collection("tickets").get("b")).toEqual({ title: "Final" });
});

test.each([
  false,
  true,
])("text follows a refused move to the original collection despite an overlapping prefix (plain edit first %s)", async (plain) => {
  const workbenchId = crypto.randomUUID();
  const prefix = JSON.stringify(["project", workbenchId, "kv", "ticket:archive:"]).slice(0, -2);
  const {
    devices: [online, offline],
    merge,
  } = await createMemoryStorageDevices({ workbenchId, textFields: [{ prefix, fields: ["/title"] }] });
  await online.collection("tickets").put("a", { title: "A" });
  await online.collection("archives").put("a", { title: "Archived" });
  await merge();
  const migrate = (storage: ExtensionStorageApi) =>
    storage.migrate(2, async (_, migration) => {
      await migration.moveCollection("tickets", { keyPrefix: "ticket:" });
      await migration.moveCollection("archives", { keyPrefix: "ticket:archive:" });
    });
  await offline.collection("archives").put("x", { title: "X" });
  await migrate(online);
  await migrate(offline);
  const id = offline.records.id("ticket:archive:x");
  if (plain)
    await offline.records.commit({
      operationId: crypto.randomUUID(),
      edits: [{ recordId: id, set: { "/flag": true } }],
    });
  await offline.text(id, "/title").edit([{ kind: "text.insert", index: 1, text: " edited" }]);
  for (let round = 0; round < 5; round++) await merge();
  expect(await online.collection("archives").get("x")).toEqual({ title: "X edited", ...(plain && { flag: true }) });
  expect(await online.collection("tickets").get("archive:x")).not.toEqual({ title: "X" });
});

test("a transitioning collection index reads both address types and prefers a live legacy item on collision", async () => {
  const storage = createMemoryStorage();
  await storage.collection("tickets").put("old", { title: "Old" });
  await storage.set("ticket:new", { title: "New" });
  await storage.set("ticket:old", { title: "Unrelated" });
  await storage.records.defineIndexes([
    {
      name: "board",
      collection: "tickets",
      movedToKeyPrefix: "ticket:",
      fields: { title: { path: ["title"], type: "string" } },
    },
  ]);
  const page = await storage.records.query({ index: "board", limit: 10, fields: ["title"] });
  expect(page.records.map((row) => row.fields.title).sort()).toEqual(["New", "Old"]);
});
test("an unseen field cannot leak from an offline item into a replacement record", async () => {
  const {
    devices: [online, offline],
    merge,
  } = await createMemoryStorageDevices();
  await online.collection("tickets").put("a", { title: "Original" });
  await merge();
  await moveTickets(online);
  const id = online.records.id("ticket:a");
  await online.records.commit({ operationId: crypto.randomUUID(), edits: [{ recordId: id, deleted: true }] });
  await online.records.commit({
    operationId: crypto.randomUUID(),
    edits: [{ recordId: id, deleted: false, replace: { independent: true } }],
  });
  await offline.collection("tickets").update("a", { title: "Original", field: "Offline" });
  for (let round = 0; round < 4; round++) await merge();
  expect((await online.records.read(id)).value).toEqual({ independent: true });
});

test("collection updates stay with the original item when a concurrent record takes its destination", async () => {
  const {
    devices: [online, offline],
    merge,
  } = await createMemoryStorageDevices();
  await online.collection("tickets").put("a", { title: "Original" });
  await merge();
  const id = online.records.id("ticket:a");
  await online.records.commit({
    operationId: crypto.randomUUID(),
    edits: [{ recordId: id, replace: { independent: true } }],
  });
  await moveTickets(offline);
  await offline.collection("tickets").update("a", { title: "Original", field: "offline" });
  for (let round = 0; round < 4; round++) await merge();
  expect((await online.records.read(id)).value).toEqual({ independent: true });
  expect(await online.collection("tickets").get("a")).toEqual({ title: "Original", field: "offline" });
});
test("a save naming both sides of a concurrent move cannot interrupt sync", async () => {
  const {
    devices: [online, offline],
    merge,
  } = await createMemoryStorageDevices();
  await online.collection("tickets").put("a", { title: "Original" });
  await merge();
  const newId = offline.records.id("ticket:a");
  const oldId = JSON.stringify([...JSON.parse(newId).slice(0, 2), "collection", "tickets", "a"]);
  await moveTickets(online);
  await offline.records.commit({
    operationId: "both-sides",
    edits: [
      { recordId: oldId, set: { "/value/title": "A" } },
      { recordId: newId, replace: { other: "B" } },
    ],
  });
  for (let round = 0; round < 3; round++) await merge();
  expect((await online.records.read(newId)).value).toEqual({ title: "Original" });
});

test.each(["exact", "restore"] as const)("a forwarded companion retains its own earlier %s condition", async (kind) => {
  const {
    devices: [online, offline],
    merge,
  } = await createMemoryStorageDevices();
  await online.collection("tickets").put("a", { title: "Original" });
  await online.set("companion", { title: "Original" });
  await merge();
  await moveTickets(online);
  const companion = offline.records.id("companion");
  const item = JSON.stringify([...JSON.parse(companion).slice(0, 2), "collection", "tickets", "a"]);
  await offline.records.commit({
    operationId: "first-save",
    edits: [
      { recordId: item, set: { "/value/title": "First" } },
      kind === "restore" ? { recordId: companion, deleted: true } : { recordId: companion, set: { "/title": "First" } },
    ],
  });
  const seen = await offline.records.read(companion);
  const second = { recordId: item, set: { "/value/title": "Second" } };
  if (kind === "exact")
    await offline.records.commit({
      operationId: "second-save",
      edits: [
        { ...second, expectedRevision: (await offline.records.read(item)).revision },
        { recordId: companion, expectedRevision: seen.revision, set: { "/title": "Second" } },
      ],
    });
  else
    await offline.records.commit({
      operationId: "second-save",
      edits: [second, { recordId: companion, deleted: false, replace: { title: "Second" } }],
    });
  await merge();
  for (const storage of [online, offline]) {
    expect(await storage.collection("tickets").get("a")).toEqual({ title: "Second" });
    expect((await storage.records.read(companion)).value).toEqual({ title: "Second" });
  }
});

test("a forwarded companion still refuses an unrelated intervening edit", async () => {
  const {
    devices: [online, offline],
    merge,
  } = await createMemoryStorageDevices();
  await online.collection("tickets").put("a", { title: "Original" });
  await online.set("companion", { flag: false, title: "Original" });
  await merge();
  await moveTickets(online);
  const companion = offline.records.id("companion");
  const item = JSON.stringify([...JSON.parse(companion).slice(0, 2), "collection", "tickets", "a"]);
  await online.records.commit({ operationId: "online", edits: [{ recordId: companion, set: { "/title": "Online" } }] });
  await offline.records.commit({
    operationId: "first",
    edits: [
      { recordId: item, set: { "/value/title": "First" } },
      { recordId: companion, set: { "/flag": true } },
    ],
  });
  await offline.records.commit({
    operationId: "second",
    edits: [
      {
        recordId: item,
        expectedRevision: (await offline.records.read(item)).revision,
        set: { "/value/title": "Second" },
      },
      {
        recordId: companion,
        expectedRevision: (await offline.records.read(companion)).revision,
        set: { "/flag": false, "/title": "Second" },
      },
    ],
  });
  await merge();
  for (const storage of [online, offline]) {
    expect(await storage.collection("tickets").get("a")).toEqual({ title: "First" });
    expect((await storage.records.read(companion)).value).toEqual({ flag: true, title: "Online" });
  }
});
