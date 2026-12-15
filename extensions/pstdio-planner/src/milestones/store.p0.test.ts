import { expect, test } from "bun:test";
import { createMemoryStorage } from "@pstdio/sdk/testing";
import { makeCommandContext } from "../commands/command-context.fixture";
import { deleteDeadlineCommand } from "./deadline-commands";
import { milestonePlacements, placeInMilestone, readMilestones } from "./store";

test("the legacy plan migrates to bounded milestone records without unbounded reads", async () => {
  const storage = createMemoryStorage();
  await storage.set("timeline.plan", {
    deadlines: [{ id: "release", date: "2030-01-01" }],
    order: [
      ...Array.from({ length: 503 }, (_, i) => ({ ticketId: `ticket-${i}`, deadlineId: "release" })),
      { ticketId: "ticket-0", deadlineId: null },
      { ticketId: "orphan", deadlineId: "removed" },
    ],
  });
  const collection = storage.collection.bind(storage);
  storage.collection = <T>(name: string) => ({
    ...collection<T>(name),
    list: async () => {
      throw new Error(`Unbounded ${name}`);
    },
  });
  storage.records.list = async () => {
    throw new Error("Unbounded record read");
  };
  expect((await readMilestones(storage)).deadlines).toHaveLength(1);
  expect(await storage.get("timeline.plan")).toBeUndefined();
  expect(await milestonePlacements(storage).get("ticket-0")).toEqual({ ticketId: "ticket-0", deadlineId: "release" });
  expect(await milestonePlacements(storage).get("orphan")).toEqual({ ticketId: "orphan", deadlineId: null });
  await placeInMilestone(storage, { ticketId: "ticket-502", deadlineId: null });
  const inRelease = await storage.records.aggregate({
    index: "timeline-placements",
    where: { field: "deadlineId", op: "eq", value: "release" },
  });
  expect(inRelease.count).toBe(502);
});

test("assigning an unknown milestone is rejected", async () => {
  const storage = createMemoryStorage();
  await expect(placeInMilestone(storage, { ticketId: "ticket", deadlineId: "missing" })).rejects.toThrow(
    'Unknown milestone "missing".',
  );
});

test("deleting a milestone leaves its tickets unscheduled", async () => {
  const storage = createMemoryStorage();
  const ctx = makeCommandContext({ storage, params: {} });
  await storage.set("timeline.plan", {
    deadlines: [{ id: "release", date: "2030-01-01" }],
    order: Array.from({ length: 150 }, (_, i) => ({ ticketId: `ticket-${i}`, deadlineId: "release" })),
  });
  await deleteDeadlineCommand.run(ctx, { deadline: "release" });
  expect((await readMilestones(storage)).deadlines).toEqual([]);
  expect((await storage.records.aggregate({ index: "timeline-placements" })).count).toBe(150);
  const remaining = await storage.records.aggregate({
    index: "timeline-placements",
    where: { field: "deadlineId", op: "eq", value: "release" },
  });
  expect(remaining.count).toBe(0);
});
