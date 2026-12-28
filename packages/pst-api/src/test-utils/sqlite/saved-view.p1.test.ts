import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_TAGS, readTicketViewPage } from "planner/testing/records";
import { createProject, openProject, ticket } from "./planner-host.fixture";

type Storage = ReturnType<ReturnType<typeof openProject>["connect"]>["storage"];
const extensionId = "pstdio.planner";
const ids = (rows: { resource?: { id: string } }[]) => rows.map((row) => row.resource?.id);
function card(i: number) {
  const edit = ticket(i);
  return {
    ...edit,
    replace: {
      ...edit.replace,
      title: i === 0 ? "Other" : `Issue ${i}`,
      statusId: i === 1 ? "done" : "ready",
      archived: i === 2,
      tags: { "default-priority": i === 3 ? ["default-priority-low"] : ["default-priority-high"] },
      dependsOn: i === 4 ? ["row-5"] : [],
      createdAt: new Date(Date.UTC(2026, 0, 1, 1, 1, Math.floor(i / 2))).toISOString(),
    },
  };
}
async function view(storage: Storage, limit: number, previous?: { revision: string; cursor?: string | null }) {
  const ctx = {
    storage,
    projectId: "p",
    extensionId,
    settings: { all: async () => ({}) },
    resources: {},
    files: {},
  } as unknown as Parameters<typeof readTicketViewPage>[0];
  const fields = ["title", "id", "status"];
  const { result } = await readTicketViewPage(
    ctx,
    {
      page: {
        search: "ISSUE",
        offset: 0,
        fields,
        limit,
        ...(previous ? { cursor: previous.cursor!, revision: previous.revision } : {}),
      },
      settings: {
        viewMode: "list",
        rowGrouping: "none",
        columnGrouping: "status",
        displayProperties: ["id", "status"],
      },
      filter: {
        conjunction: "and",
        rules: [
          { attributeId: "archived", condition: "is-any-of", value: ["active"] },
          { attributeId: "status", condition: "is-any-of", value: ["ready", "in-progress"] },
          { attributeId: "priority", condition: "is-none-of", value: ["default-priority-low"] },
        ],
      },
      sorts: [{ attributeId: "created", direction: "desc" }],
    },
    {},
    fields,
    limit === 0,
  );
  return result;
}

test("a saved Planner filter uses created order, stable ties, statistics, and live dependencies", async () => {
  const root = mkdtempSync(join(tmpdir(), "sqlite-view-"));
  try {
    await createProject(root, 10, "local", { ticket: card, tags: DEFAULT_TAGS.map((seed) => seed()) });
    {
      using host = openProject(root, "local");
      const { storage } = host.connect("p", extensionId);
      const first = await view(storage, 3);
      const count = async (op: "missing" | "exists") =>
        (await storage.records.aggregate({ index: "ticket-view-native", where: { field: "blockedReason", op } })).count;
      expect(await count("missing")).toBe(10);
      expect(await count("exists")).toBe(0);
      expect(first.page).toMatchObject({ total: 7, filteredTotal: 6 });
      expect(ids(first.rows)).toEqual(["row-8", "row-9", "row-6"]);
      expect(first.page.cursor).toBeTruthy();
      const next = await view(storage, 3, first.page);
      expect(ids(next.rows)).toEqual(["row-7", "row-4", "row-5"]);
      expect(next.page.cursor).toBeFalsy();
      const counts = await view(storage, 0);
      expect(counts.rows).toHaveLength(0);
      expect(counts.page.statistics?.priority).toMatchObject({
        values: [{ label: "default-priority-high", count: 6 }],
      });
      const attention = counts.page.statistics?.needsAttention;
      expect(attention).toMatchObject({
        values: expect.arrayContaining([
          expect.objectContaining({ label: "yes", count: 2 }),
          expect.objectContaining({ label: "no", count: 4 }),
        ]),
      });
      const recordId = storage.records.id("ticket:row-5");
      const saved = await storage.records.read(recordId);
      const outcome = await storage.records.commitIfCurrent({
        operationId: "finish",
        edits: [{ recordId, expectedRevision: saved.revision, set: { "/statusId": "done" } }],
      });
      expect(outcome?.state).toBe("saved-locally");
      await expect(view(storage, 3, first.page)).rejects.toThrow("stale");
    }
    using host = openProject(root, "local");
    const { storage } = host.connect("p", extensionId);
    const counts = await view(storage, 0);
    expect(counts.page.filteredTotal).toBe(5);
    expect(counts.page.statistics?.needsAttention).toMatchObject({ values: [{ label: "no", count: 5 }] });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
