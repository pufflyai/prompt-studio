import { expect, test } from "bun:test";
import { makeCommandContext } from "../commands/command-context.fixture";
import { reorderTicket } from "../commands/reorder-ticket";
import { importedAddress, importedTickets, readImported, seedImported } from "./imported-ticket.fixture";
import { migratePlannerStorage } from "./migrate-storage";
import { plannerDevices, plannerStorage } from "./planner-storage.fixture";
import { ensureTicketStorage } from "./read-migrated-tickets";

import { seedTicketIdentity } from "./ticket-context.fixture";

const legacyTicket = (id: string, sortOrder: number) => ({
  id,
  title: id,
  content: "Keep these instructions",
  statusId: "ready",
  archived: false,
  sortOrder,
  createdAt: "2026-11-05T00:00:00Z",
  updatedAt: "2026-11-05T00:00:00Z",
});

test("offline Planner migrations and moves preserve every card in one movable order", async () => {
  const pair = plannerDevices();
  const [first, second] = pair.devices;
  for (const id of ["a", "c", "e"]) {
    await seedImported(first, legacyTicket(id, id.charCodeAt(0)));
  }
  await pair.merge();
  await seedImported(first, legacyTicket("b", 98));
  await seedImported(second, legacyTicket("d", 98));
  const contexts = pair.devices.map((storage) => makeCommandContext({ storage, params: {} }));
  for (const storage of pair.devices) {
    await storage.records.migrate(3, async () => {});
    for (const id of ["a", "b", "c", "d", "e"]) seedTicketIdentity(storage, { id, shorthand: `T-${id}` });
  }
  for (const ctx of contexts) await migratePlannerStorage(ctx);
  // Both devices moved the tickets offline; the losing device forwards its order writes and the
  // winner's catch-up moves its cards, so convergence takes a few sync rounds.
  for (let round = 0; round < 3; round++) await pair.merge();
  const ordered = async (storage: typeof first) => {
    const rows = await importedTickets(storage);
    for (const row of rows) {
      expect(typeof row.position).toBe("string");
      expect(row).not.toHaveProperty("sortOrder");
      expect(row.content).toBe("Keep these instructions");
    }
    return rows.sort((a, b) => (a.position! < b.position! ? -1 : 1));
  };
  const migrated = await ordered(first);
  expect(await ordered(second)).toEqual(migrated);
  expect(new Set(migrated.map(({ position }) => position)).size).toBe(5);
  const ids = migrated.map(({ id }) => id);
  // Two offline moves into the same gap must create separate positions, not a shared numeric midpoint.
  await reorderTicket(contexts[0]!, { rowId: ids[3]!, beforeRowId: ids[1]! });
  await reorderTicket(contexts[1]!, { rowId: ids[4]!, beforeRowId: ids[1]! });
  await pair.merge();
  const moved = await ordered(first);
  expect(await ordered(second)).toEqual(moved);
  expect(moved.map(({ id }) => id).sort()).toEqual(["a", "b", "c", "d", "e"]);
  expect(new Set(moved.map(({ position }) => position)).size).toBe(5);
  // A subsequent migration/read does not reset the converged manual moves.
  for (const ctx of contexts) await migratePlannerStorage(ctx);
  await reorderTicket(contexts[1]!, { rowId: moved.at(-1)!.id, beforeRowId: moved[0]!.id });
  await pair.merge();
  expect(await ordered(first)).toEqual(await ordered(second));
  expect((await ordered(first))[0]!.id).toBe(moved.at(-1)!.id);
});

test("a legacy card arriving after the shared migration remains movable", async () => {
  const pair = plannerDevices();
  for (const storage of pair.devices) {
    await storage.records.migrate(3, async () => {});
    for (const id of ["a", "c", "late"]) seedTicketIdentity(storage, { id, shorthand: `T-${id}` });
  }
  await seedImported(pair.devices[0], legacyTicket("a", 0));
  await seedImported(pair.devices[0], legacyTicket("c", 2));
  await pair.merge();
  const contexts = pair.devices.map((storage) => makeCommandContext({ storage, params: {} }));
  await migratePlannerStorage(contexts[0]!);
  await reorderTicket(contexts[0]!, { rowId: "a" });
  await seedImported(pair.devices[1], legacyTicket("late", 1));
  await pair.merge();
  for (const ctx of contexts) await ensureTicketStorage(ctx);
  await pair.merge();
  const imported = await readImported(pair.devices[0], "late");
  const moved = await readImported(pair.devices[0], "a");
  expect(imported!.position! > moved!.position!).toBe(true);
  await reorderTicket(contexts[0]!, { rowId: "a" });
  const rows = await importedTickets(pair.devices[0]);
  expect(rows.every(({ position }) => typeof position === "string")).toBe(true);
  expect(rows.find(({ id }) => id === "a")!.position! > rows.find(({ id }) => id === "late")!.position!).toBe(true);
});

test("a content edit read before migration cannot remove the imported position", async () => {
  const { updateTicket } = await import("./collections");
  const storage = plannerStorage();
  const ctx = makeCommandContext({ storage, params: {} });
  seedTicketIdentity(storage, { id: "a", shorthand: "T-a" });
  const before = { ...legacyTicket("a", 0), shorthand: "T-a" };
  await seedImported(storage, before);
  await migratePlannerStorage(ctx);
  await updateTicket(ctx, { ...before, title: "User edit" });
  const saved = await readImported(storage, "a");
  expect(saved!.title).toBe("User edit");
  expect(typeof saved!.position).toBe("string");
  expect(saved).not.toHaveProperty("sortOrder");
});

test("an order import keeps a remote edit received after its observed read", async () => {
  const pair = plannerDevices();
  const [first, second] = pair.devices;
  await first.records.migrate(3, async () => {});
  await seedImported(first, legacyTicket("a", 0));
  await pair.merge();
  let edited = false;
  // Intercept the position batch after Planner has observed the current ranks.
  const storage: typeof first = {
    ...first,
    records: {
      ...first.records,
      async commit(group) {
        if (group.edits.some((edit) => edit.id === importedAddress(first, "a")) && !edited) {
          edited = true;
          await second.records.commit({
            operationId: "remote",
            edits: [
              {
                kind: "tickets",
                id: importedAddress(second, "a"),
                text: {
                  "/value/title": [
                    { kind: "text.delete", index: 0, count: 1 },
                    { kind: "text.insert", index: 0, text: "Remote edit" },
                  ],
                },
              },
            ],
          });
          await pair.merge();
        }
        return first.records.commit(group);
      },
    },
  };
  await migratePlannerStorage(makeCommandContext({ storage, params: {} }));
  await pair.merge();
  expect(edited).toBe(true);
  for (const device of pair.devices) {
    const saved = await readImported(device, "a");
    expect(saved!.title).toBe("Remote edit");
    expect(typeof saved!.position).toBe("string");
    expect(saved).not.toHaveProperty("sortOrder");
  }
});

test("a content edit during an interrupted import keeps negative legacy ranks until cleanup", async () => {
  const storage = plannerStorage();
  await storage.records.migrate(3, async () => {});
  await seedImported(storage, legacyTicket("z", -2));
  await seedImported(storage, legacyTicket("a", -1));
  for (const id of ["z", "a"]) seedTicketIdentity(storage, { id, shorthand: `T-${id}` });
  const ctx = makeCommandContext({ storage, params: {} });
  let interrupted = false;
  // Intercept the position batch after Planner has observed the current ranks.
  const pausing: typeof storage = {
    ...storage,
    records: {
      ...storage.records,
      async commit(group) {
        if (group.edits.some((edit) => "set" in edit && edit.set?.["/value/position"]) && !interrupted) {
          interrupted = true;
          await storage.records.commit({
            operationId: "edit",
            edits: [
              {
                kind: "tickets",
                id: importedAddress(storage, "z"),
                text: {
                  "/value/title": [
                    { kind: "text.delete", index: 0, count: 1 },
                    { kind: "text.insert", index: 0, text: "User edit" },
                  ],
                },
              },
            ],
          });
          throw new Error("Interrupted before saving positions");
        }
        return storage.records.commit(group);
      },
    },
  };
  await expect(migratePlannerStorage(makeCommandContext({ storage: pausing, params: {} }))).rejects.toThrow(
    "Interrupted",
  );
  expect((await readImported(storage, "z"))!.sortOrder).toBe(-2);
  await migratePlannerStorage(ctx);
  const rows = (await importedTickets(storage)).sort((a, b) => (a.position! < b.position! ? -1 : 1));
  expect(rows.map(({ id }) => id)).toEqual(["z", "a"]);
  expect(rows[0]!.title).toBe("User edit");
  for (const row of rows) expect(row).not.toHaveProperty("sortOrder");
});

test("a private override leaves arriving legacy order to the synced extension", async () => {
  const storage = plannerStorage();
  await storage.records.migrate(4, async () => {});
  await seedImported(storage, legacyTicket("a", 0));
  const readonly = {
    ...storage,
    records: { ...storage.records, canMigrate: async () => false, migrate: async () => {} },
  };
  seedTicketIdentity(readonly, { id: "a", shorthand: "T-a" });
  await ensureTicketStorage(makeCommandContext({ storage: readonly, params: {} }));
  expect(await readImported(storage, "a")).not.toHaveProperty("position");
  expect(await readImported(storage, "a")).toMatchObject({ sortOrder: 0 });
});
