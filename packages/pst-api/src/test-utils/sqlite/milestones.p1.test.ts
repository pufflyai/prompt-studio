import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readTicketViewPage } from "planner/testing/records";
import { createProject, openProject, ticket } from "./planner-host.fixture";

type Storage = ReturnType<ReturnType<typeof openProject>["connect"]>["storage"];
const extensionId = "pstdio.planner";
const fields = ["title", "milestone", "milestoneDate", "milestoneState"];
async function view(storage: Storage) {
  const ctx = {
    storage,
    projectId: "p",
    extensionId,
    settings: { all: async () => ({}) },
    resources: {},
    files: {},
  } as unknown as Parameters<typeof readTicketViewPage>[0];
  const { result } = await readTicketViewPage(
    ctx,
    { page: { search: "", offset: 0, fields, limit: 10 } },
    {},
    fields,
    false,
  );
  return result.rows.map((row) => row.attributes);
}

test("Planner derives milestone progress from live placements and active tickets on both sides of reopen", async () => {
  const root = mkdtempSync(join(tmpdir(), "ps-milestone-"));
  try {
    await createProject(root, 4, "local", {
      tags: [],
      ticket(i) {
        const row = ticket(i);
        return {
          ...row,
          replace: { ...row.replace, archived: i === 2, statusId: i === 0 || i === 3 ? "done" : "ready" },
        };
      },
    });
    const date = "2199-01-03";
    const deadlineId = "release";
    {
      using host = openProject(root, "local");
      const { storage } = host.connect("p", extensionId);
      await storage.set("timeline.deadlines", { deadlines: [{ id: deadlineId, date }] });
      const assignments = storage.collection("timeline.placements");
      await expect(assignments.put("row-0", { ticketId: "row-1", deadlineId })).rejects.toThrow("Invalid placement");
      for (const ticketId of ["row-0", "row-1", "row-2", "missing"])
        await assignments.put(ticketId, { ticketId, deadlineId });
      const before = await view(storage);
      expect(await progress(storage)).toMatchObject({
        count: 3,
        metrics: { done: 2 },
        groups: [
          { value: deadlineId, count: 2, metrics: { done: 1 } },
          { value: null, count: 1, metrics: { done: 1 } },
        ],
      });
      await expect(
        storage.records.query({
          index: "ticket-view-native",
          fields: ["milestone"],
          limit: 1,
          computed: { milestone: { type: "string", expression: { field: "linkScope" } } },
        }),
      ).rejects.toThrow("Unsupported milestone field");

      expect(before[0]).toMatchObject({ milestone: deadlineId, milestoneDate: date, milestoneState: "open" });
      expect(before[2]?.milestoneState).toBe("unscheduled");
      expect(before[3]?.milestoneState).toBe("unscheduled");
      const query = { index: "ticket-view-native", fields: ["id", "deadlineId"], limit: 1 };
      const first = await storage.records.query(query);
      expect(first.cursor).toBeTruthy();
      await assignments.put("row-1", { ticketId: "row-1", deadlineId: null });
      await expect(storage.records.query({ ...query, cursor: first.cursor! })).rejects.toThrow();
      expect((await view(storage))[0]?.milestoneState).toBe("complete");
      const recordId = storage.records.id("ticket:row-0");
      const saved = await storage.records.read(recordId);
      await storage.records.commitIfCurrent({
        operationId: "reopen",
        edits: [{ recordId, expectedRevision: saved.revision, set: { "/statusId": "ready" } }],
      });
    }
    using reopened = openProject(root, "local");
    const { storage } = reopened.connect("p", extensionId);
    const after = await view(storage);
    expect(after[0]).toMatchObject({ milestone: deadlineId, milestoneDate: date, milestoneState: "open" });
    expect(after[1]?.milestoneState).toBe("unscheduled");
    const count = await storage.records.aggregate({
      index: "ticket-view-native",
      where: { field: "deadlineId", op: "eq", value: deadlineId },
    });
    expect(count.count).toBe(2);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

function progress(storage: Storage) {
  return storage.records.aggregate({
    index: "ticket-view",
    where: { field: "archived", op: "ne", value: true },
    groupBy: "deadlineId",
    computed: {
      completedMilestoneTicket: {
        type: "number",
        cases: [{ when: { field: "statusId", op: "in", value: ["done"] }, value: 1 }],
        otherwise: 0,
      },
    },
    metrics: { done: { operation: "sum", field: "completedMilestoneTicket" } },
  });
}

test("an empty project still returns zero completed tickets", async () => {
  const root = mkdtempSync(join(tmpdir(), "ps-empty-progress-"));
  try {
    await createProject(root, 0, "local");
    using host = openProject(root, "local");
    const { storage, page } = host.connect("p", extensionId);
    await page();
    expect(await progress(storage)).toMatchObject({ count: 0, metrics: { done: 0 }, groups: [] });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
