import { describe, expect, test } from "bun:test";
import { makeCommandArgs } from "../commands/command-context.fixture";
import { setTicketAttributeCommand } from "../commands/set-ticket-attribute";
import { tagsCollection } from "./collections";
import { seedImported } from "./imported-ticket.fixture";
import { plannerDevices } from "./planner-storage.fixture";
import { DEFAULT_TAGS } from "./seed";
import { seedTicketIdentity } from "./ticket-context.fixture";
import { ticketRecords } from "./ticket-records";
import { readTicketTags } from "./ticket-tag-storage";
import type { StoredTag, StoredTicket } from "./types";

const option = (id: string, sortOrder: number) => ({
  id,
  name: id,
  color: "gray",
  sortOrder,
  icon: null,
  description: null,
});

const track: StoredTag = {
  id: "track",
  name: "Track",
  type: "single_select",
  sortOrder: 10,
  options: [option("api", 0), option("ui", 1)],
};
const flags: StoredTag = {
  id: "flags",
  name: "Flags",
  type: "multi_select",
  sortOrder: 11,
  options: [option("risky", 0), option("blocked-upstream", 1), option("needs-docs", 2)],
};

const ticket: StoredTicket = {
  id: "ticket",
  title: "Ticket",
  content: "# Ticket",
  statusId: "ready",
  tags: { "default-priority": "default-priority-low", flags: ["risky"] },
  archived: false,
  sortOrder: 0,
  createdAt: "2026-10-01T00:00:00.000Z",
  updatedAt: "2026-10-01T00:00:00.000Z",
};

test("concurrent option choices have the same resolved order before and after serialization", () => {
  const read = (options: Record<string, boolean>) =>
    readTicketTags({ ...ticket, tags: {}, tagSelections: { flags: { type: "multi", options } } }).tags?.flags;
  expect(read({ risky: true, "needs-docs": true })).toEqual(["needs-docs", "risky"]);
  expect(read({ "needs-docs": true, risky: true })).toEqual(["needs-docs", "risky"]);
});

const offlineDevices = async () => {
  const definitions = [...DEFAULT_TAGS.map((seed) => seed()), track, flags];
  const pair = plannerDevices();
  const [initial] = pair.devices;
  await initial.records.migrate(5, async () => {});
  for (const tag of definitions) await tagsCollection(initial).put(tag.id, tag);
  await seedImported(initial, ticket);
  await pair.merge();
  for (const device of pair.devices) seedTicketIdentity(device, { id: ticket.id, shorthand: "T-1" });
  const set = (device: 0 | 1, attributeId: string, value: string | string[]) =>
    setTicketAttributeCommand.run(
      ...makeCommandArgs({ storage: pair.devices[device], params: { rowId: ticket.id, attributeId, value } }),
    );
  const tagsOn = async (device: 0 | 1) => (await ticketRecords(pair.devices[device]).get(ticket.id))?.tags;
  return { pair, set, tagsOn };
};

describe("tag edits from two offline devices", () => {
  test("a Priority change on one device and a Track change on the other both survive", async () => {
    const { pair, set, tagsOn } = await offlineDevices();

    await set(0, "priority", "default-priority-high");
    await set(1, "track", "ui");
    await pair.merge();

    for (const device of [0, 1] as const) {
      expect(await tagsOn(device)).toEqual({
        "default-priority": "default-priority-high",
        track: "ui",
        flags: ["risky"],
      });
    }
  });

  test("two different Track values end as one Track value, the same on both devices", async () => {
    const { pair, set, tagsOn } = await offlineDevices();

    await set(0, "track", "api");
    await set(1, "track", "ui");
    await pair.merge();

    const merged = await tagsOn(0);
    expect(["api", "ui"]).toContain(merged?.track as string);
    expect(await tagsOn(1)).toEqual(merged);
  });

  test("flags added on each device are both kept", async () => {
    const { pair, set, tagsOn } = await offlineDevices();

    await set(0, "flags", ["risky", "blocked-upstream"]);
    await set(1, "flags", ["risky", "needs-docs"]);
    await pair.merge();

    for (const device of [0, 1] as const) {
      expect(new Set((await tagsOn(device))?.flags)).toEqual(new Set(["risky", "blocked-upstream", "needs-docs"]));
    }
  });

  test("clearing every flag on one device keeps a flag that the other device adds", async () => {
    const { pair, set, tagsOn } = await offlineDevices();

    await set(0, "flags", []);
    await set(1, "flags", ["risky", "needs-docs"]);
    await pair.merge();

    for (const device of [0, 1] as const) expect((await tagsOn(device))?.flags).toEqual(["needs-docs"]);
  });

  test("converged selections survive ordinary ticket edits and later remove/add rounds", async () => {
    const { pair, set, tagsOn } = await offlineDevices();
    await set(0, "flags", ["risky", "blocked-upstream"]);
    await set(1, "flags", ["risky", "needs-docs"]);
    await pair.merge();
    const records = ticketRecords(pair.devices[0]);
    await records.put(ticket.id, { ...(await records.get(ticket.id))!, title: "Renamed" });
    await pair.merge();
    for (const device of [0, 1] as const) {
      expect((await ticketRecords(pair.devices[device]).get(ticket.id))?.title).toBe("Renamed");
      expect(new Set((await tagsOn(device))?.flags)).toEqual(new Set(["risky", "blocked-upstream", "needs-docs"]));
    }
    await set(0, "flags", ["needs-docs"]);
    await set(1, "flags", ["risky", "blocked-upstream"]);
    await pair.merge();
    for (const device of [0, 1] as const) expect((await tagsOn(device))?.flags).toEqual([]);
    await set(0, "flags", ["risky"]);
    await set(1, "flags", ["needs-docs"]);
    await pair.merge();
    for (const device of [0, 1] as const)
      expect(new Set((await tagsOn(device))?.flags)).toEqual(new Set(["risky", "needs-docs"]));
  });
});

test("a later offline multi-select addition remains visible after a concurrent scalar conversion", async () => {
  const { pair, set, tagsOn } = await offlineDevices();
  await set(0, "flags", ["risky", "blocked-upstream"]);
  await pair.merge();
  await set(0, "flags", ["risky"]);
  await pair.merge();
  const first = ticketRecords(pair.devices[0]);
  const observed = (await first.get(ticket.id))!;
  await first.put(ticket.id, { ...observed, tags: { ...observed.tags, flags: "risky" } });
  await set(1, "flags", ["risky", "needs-docs"]);
  await pair.merge();
  for (const device of [0, 1] as const)
    expect(new Set((await tagsOn(device))?.flags)).toEqual(new Set(["risky", "needs-docs"]));
});

test("a multi-select conversion keeps a concurrent changed scalar visible", async () => {
  const { pair, tagsOn } = await offlineDevices();
  const first = ticketRecords(pair.devices[0]);
  let observed = (await first.get(ticket.id))!;
  await first.put(ticket.id, { ...observed, tags: { ...observed.tags, flags: "risky" } });
  await pair.merge();
  observed = (await first.get(ticket.id))!;
  const second = ticketRecords(pair.devices[1]);
  const other = (await second.get(ticket.id))!;
  await first.put(ticket.id, { ...observed, tags: { ...observed.tags, flags: "blocked-upstream" } });
  await second.put(ticket.id, { ...other, tags: { ...other.tags, flags: ["risky"] } });
  await pair.merge();
  for (const device of [0, 1] as const)
    expect(new Set((await tagsOn(device))?.flags)).toEqual(new Set(["risky", "blocked-upstream"]));
  const merged = (await first.get(ticket.id))!;
  await first.put(ticket.id, { ...merged, tags: { ...merged.tags, flags: ["risky"] } });
  await pair.merge();
  for (const device of [0, 1] as const) expect((await tagsOn(device))?.flags).toEqual(["risky"]);
});

test("repeated multi and single conversions keep only the newly selected flags", async () => {
  const { pair, set, tagsOn } = await offlineDevices();
  await set(0, "flags", ["risky", "blocked-upstream"]);
  await pair.merge();
  const first = ticketRecords(pair.devices[0]);
  const observed = (await first.get(ticket.id))!;
  await first.put(ticket.id, { ...observed, tags: { ...observed.tags, flags: "risky" } });
  await pair.merge();
  for (const device of [0, 1] as const) expect((await tagsOn(device))?.flags).toBe("risky");
  await set(0, "flags", ["risky", "needs-docs"]);
  await pair.merge();
  for (const device of [0, 1] as const)
    expect(new Set((await tagsOn(device))?.flags)).toEqual(new Set(["risky", "needs-docs"]));
});

test("an option edit keeps a newer body and escapes property and option IDs", async () => {
  const { pair } = await offlineDevices();
  const [storage] = pair.devices;
  const ticketStore = ticketRecords(storage);
  const observed = (await ticketStore.read(ticket.id))!;
  await ticketStore.put(ticket.id, { ...observed.value, content: "# Concurrent body" });
  const tags = { ...observed.value.tags, "path/~key": ["option~/one"] };
  expect(await ticketStore.updateIfUnchanged(ticket.id, observed, { ...observed.value, tags })).toBe(true);
  await pair.merge();
  for (const device of pair.devices)
    expect(await ticketRecords(device).get(ticket.id)).toMatchObject({ content: "# Concurrent body", tags });
});
