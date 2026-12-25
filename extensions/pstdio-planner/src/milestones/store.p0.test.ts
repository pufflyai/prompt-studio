import { expect, test } from "bun:test";
import { projectRecordId } from "@pstdio/sdk/data";
import { makeCommandContext } from "../commands/command-context.fixture";
import { plannerStorage } from "../data/planner-storage.fixture";
import { deleteDeadlineCommand } from "./deadline-commands";
import { seedPlan } from "./plan.fixture";
import { milestonePlacements, placeInMilestone, readMilestones } from "./store";

test("the legacy plan migrates to bounded milestone records without unbounded reads", async () => {
  const storage = plannerStorage();
  await seedPlan(storage, {
    deadlines: [{ id: "release", date: "2030-01-01" }],
    order: [
      ...Array.from({ length: 503 }, (_, i) => ({ ticketId: `ticket-${i}`, deadlineId: "release" })),
      { ticketId: "ticket-0", deadlineId: null },
      { ticketId: "orphan", deadlineId: "removed" },
    ],
  });
  const getMany = storage.records.getMany.bind(storage.records);
  const sizes: number[] = [];
  storage.records.getMany = async (ids) => {
    sizes.push(ids.length);
    return getMany(ids);
  };
  const read = await readMilestones(storage);
  expect(read.deadlines).toHaveLength(1);
  expect(Math.max(...sizes)).toBe(100);
  expect(await storage.records.get(projectRecordId(storage.records.projectId, "timeline.plan"))).toBeUndefined();
  expect(await milestonePlacements(storage).get("ticket-0")).toEqual({ ticketId: "ticket-0", deadlineId: "release" });
  expect(await milestonePlacements(storage).get("orphan")).toEqual({ ticketId: "orphan", deadlineId: null });
  await placeInMilestone(storage, { ticketId: "ticket-502", deadlineId: null });
  const inRelease = await storage.records.count({
    kind: "timeline.placements",
    where: { "/value/deadlineId": "release" },
  });
  expect(inRelease).toBe(502);
});

test("assigning an unknown milestone is rejected", async () => {
  const storage = plannerStorage();
  await expect(placeInMilestone(storage, { ticketId: "ticket", deadlineId: "missing" })).rejects.toThrow(
    'Unknown milestone "missing".',
  );
});

test("deleting a milestone leaves its tickets unscheduled", async () => {
  const storage = plannerStorage();
  const ctx = makeCommandContext({ storage, params: {} });
  await seedPlan(storage, {
    deadlines: [{ id: "release", date: "2030-01-01" }],
    order: Array.from({ length: 150 }, (_, i) => ({ ticketId: `ticket-${i}`, deadlineId: "release" })),
  });
  await deleteDeadlineCommand.run(ctx, { deadline: "release" });
  expect((await readMilestones(storage)).deadlines).toEqual([]);
  expect(await storage.records.count({ kind: "timeline.placements" })).toBe(150);
  const remaining = await storage.records.count({
    kind: "timeline.placements",
    where: { "/value/deadlineId": "release" },
  });
  expect(remaining).toBe(0);
});

test("an interrupted import keeps edits to migrated placements and existing metadata", async () => {
  const storage = plannerStorage();
  await seedPlan(storage, {
    deadlines: [{ id: "r", date: "2030-01-01" }],
    order: Array.from({ length: 101 }, (_, i) => ({ ticketId: String(i), deadlineId: "r" })),
  });
  const { records } = storage;
  const commit = records.commit.bind(records);
  let calls = 0;
  records.commit = async (input) => {
    if (++calls === 2) throw new Error("interrupted");
    return commit(input);
  };
  await expect(readMilestones(storage)).rejects.toThrow("interrupted");
  expect((await milestonePlacements(storage).get("0"))?.deadlineId).toBe("r");
  await milestonePlacements(storage).put("0", { ticketId: "0", deadlineId: null });
  const deadlines = [{ id: "r", date: "2030-04-04" }];
  await records.commit({
    operationId: records.ids.create(),
    edits: [{ kind: "setting", id: projectRecordId(records.projectId, "timeline.deadlines"), replace: { deadlines } }],
  });
  expect((await readMilestones(storage)).deadlines).toEqual(deadlines);
  expect((await milestonePlacements(storage).get("0"))?.deadlineId).toBeNull();
  expect((await milestonePlacements(storage).get("100"))?.deadlineId).toBe("r");
});

test("an override reads an old plan without taking the upgrade from the published extension", async () => {
  const storage = plannerStorage();
  const deadlines = [{ id: "release", date: "2030-01-01" }];
  await seedPlan(storage, { deadlines, order: [{ ticketId: "old", deadlineId: "release" }] });
  const overridden = {
    ...storage,
    records: { ...storage.records, canMigrate: async () => false, migrate: async () => {} },
  };
  const id = projectRecordId(storage.records.projectId, "timeline.plan");
  expect((await readMilestones(overridden)).deadlines).toEqual(deadlines);
  expect(await milestonePlacements(overridden).get("old")).toMatchObject({ deadlineId: "release" });
  expect(await storage.records.get(id)).toBeDefined();
  expect(await storage.records.count({ kind: "timeline.placements" })).toBe(0);
  expect((await readMilestones(storage)).deadlines).toEqual(deadlines);
  expect(await storage.records.get(id)).toBeUndefined();
  expect(await milestonePlacements(overridden).get("old")).toMatchObject({ deadlineId: "release" });
});
