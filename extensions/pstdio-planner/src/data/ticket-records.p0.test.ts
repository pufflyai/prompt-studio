import { expect, test } from "bun:test";
import { projectCollectionItemId, projectRecordId } from "@pstdio/sdk/data";
import { plannerStorage } from "./planner-storage.fixture";
import { changeTicketRecord, isDeletedTicket, ticketRecords } from "./ticket-records";

const ticket = (id: string) => ({
  id,
  content: "# Original",
  title: "Original",
  statusId: "ready",
  archived: false,
  createdAt: "now",
  updatedAt: "now",
});
test("an imported collection override keeps its address, text and original deterministic order", async () => {
  const storage = plannerStorage();
  const { records } = storage;
  const id = projectCollectionItemId(records.projectId, "tickets", "old");
  const kv = projectRecordId(records.projectId, "ticket:older");
  await records.commit({
    operationId: "import",
    edits: [
      { kind: "tickets", id, replace: { value: { ...ticket("old"), parallelizable: false, sortOrder: 1 } } },
      { kind: "ticket", id: kv, replace: { ...ticket("older"), sortOrder: -1 } },
      { kind: "ticket", id: "plain", replace: ticket("plain") },
    ],
  });
  const service = ticketRecords(storage);
  const [first, second, third] = await Promise.all(["older", "plain", "old"].map((key) => service.get(key)));
  expect(first!.position! < second!.position! && second!.position! < third!.position!).toBe(true);
  expect(third).not.toHaveProperty("parallelizable");
  expect(first).not.toHaveProperty("sortOrder");
  await changeTicketRecord(storage, "old", (current) => ({ ...current, content: "# Updated" }));
  expect((await records.get(id))?.value.value).toMatchObject({ content: "# Updated" });
  expect(await records.get("old")).toBeUndefined();
  expect((await service.read("older"))?.recordId).toBe(kv);
  expect((await service.read("old"))?.field).toBe("/value/content");
});

test("ticket cleanup distinguishes deletion from absence and removes colliding addresses together", async () => {
  const storage = plannerStorage();
  const { records } = storage;
  const id = projectCollectionItemId(records.projectId, "tickets", "one");
  const kv = projectRecordId(records.projectId, "ticket:one");
  await records.commit({
    operationId: "import",
    edits: [
      { kind: "tickets", id, replace: { value: { ...ticket("one"), title: "Winner", position: "A" } } },
      { kind: "ticket", id: kv, replace: { ...ticket("one"), position: "A" } },
    ],
  });
  const service = ticketRecords(storage);
  expect(await isDeletedTicket(storage, "missing")).toBe(false);
  expect((await service.get("one"))?.title).toBe("Winner");
  expect(await service.delete("one")).toBe(true);
  for (const key of [kv, id]) expect(await records.deletion(key)).toBe("deleted");
  expect(await isDeletedTicket(storage, "one")).toBe(true);
  expect(await service.get("one")).toBeUndefined();
  expect(await service.createIfAbsent("one", ticket("one"))).toBe(false);
});

test("the full collaborative body survives a concurrent change during a status edit", async () => {
  const storage = plannerStorage();
  const service = ticketRecords(storage);
  const content = "界".repeat(450000);
  await service.put("large", { ...ticket("large"), content });
  let attempt = 0;
  await changeTicketRecord(storage, "large", async (current) => {
    if (!attempt++) await service.put("large", { ...current, statusId: "other", content: `${content}!` });
    return { ...current, statusId: "done" };
  });
  const saved = await service.get("large");
  expect(saved?.statusId).toBe("done");
  expect(saved?.content === `${content}!`).toBe(true);
});

test("an interrupted import resumes in bounded pages without losing the original ranks", async () => {
  const storage = plannerStorage();
  const { records } = storage;
  const edits = Array.from({ length: 205 }, (_, i) => ({
    id: String(i),
    kind: "ticket",
    replace: { ...ticket(String(i)), sortOrder: 205 - i, parallelizable: i % 2 ? "no" : false },
  }));
  await records.commit({ operationId: "many", edits });
  let writes = 0;
  const interrupted = {
    ...storage,
    records: {
      ...records,
      commit: async (input: Parameters<typeof records.commit>[0]) => {
        expect(input.edits.length).toBeLessThanOrEqual(100);
        if (++writes === 2) throw new Error("interrupted");
        return records.commit(input);
      },
    },
  };
  await expect(ticketRecords(interrupted).get("0")).rejects.toThrow("interrupted");
  const first = await records.get("204");
  expect(first?.value.position).toBeString();
  expect(first?.value.sortOrder).toBe(1);
  const resumed = ticketRecords(storage);
  await resumed.get("0");
  expect((await records.get("204"))?.value.position).toBe(first?.value.position);
  let last = "";
  for (let offset = 0; offset < edits.length; offset += 100) {
    const rows = await records.getMany(
      edits
        .toReversed()
        .slice(offset, offset + 100)
        .map((row) => row.id),
    );
    for (const row of rows) {
      expect(row?.value).not.toHaveProperty("parallelizable");
      expect(row?.value).not.toHaveProperty("sortOrder");
      const position = String(row?.value.position);
      expect(position > last).toBe(true);
      last = position;
    }
  }
});

test("replacing a ticket keeps host resource links outside public ticket data at both addresses", async () => {
  const storage = plannerStorage();
  const { records } = storage;
  const links = { "context:workspace:w": { fromTarget: true, localTarget: { type: "workspace", id: "w" } } };
  const imported = projectCollectionItemId(records.projectId, "tickets", "old");
  await records.commit({
    operationId: "linked",
    edits: [
      { id: "fresh", kind: "ticket", replace: { ...ticket("fresh"), links } },
      { id: imported, kind: "tickets", replace: { value: ticket("old"), links } },
    ],
  });
  const service = ticketRecords(storage);
  for (const [id, address] of [
    ["fresh", "fresh"],
    ["old", imported],
  ] as const) {
    expect(await service.get(id)).not.toHaveProperty("links");
    await service.put(id, { ...ticket(id), statusId: "done" }, true);
    expect((await records.get(address))?.value.links).toEqual(links);
    expect((await service.get(id))?.statusId).toBe("done");
  }
});
