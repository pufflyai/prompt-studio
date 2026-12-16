import { expect, test } from "bun:test";
import { applyKanbanMove, buildKanbanMove } from "./kanban-move";

import { kanbanMoveHandlers } from "./kanban-renderer-move-handlers";
import { DEFAULT_KANBAN_RENDERER_SETTINGS } from "./types";

const rows = [
  { id: "a", title: "A", attributes: { status: "todo", priority: "high" } },
  { id: "b", title: "B", attributes: { status: "done", priority: "low" } },
  { id: "c", title: "C", attributes: { status: "todo", priority: "high" } },
];

test("one manual move retains destination intent and its order target", () => {
  const move = buildKanbanMove({
    rowId: "a",
    columnGrouping: "status",
    rowGrouping: "priority",
    targetColumnId: "todo",
    targetGroupKey: "low",
    beforeRowId: "c",
    sorts: [],
  });
  expect(move).toEqual({ rowId: "a", attributes: { status: "todo", priority: "low" }, order: { beforeRowId: "c" } });
});

test("sorted moves leave manual ordering alone", () => {
  const move = buildKanbanMove({
    rowId: "a",
    columnGrouping: "status",
    rowGrouping: "none",
    targetColumnId: "done",
    beforeRowId: "b",
    sorts: [{ attributeId: "title", direction: "asc" }],
  });
  expect(move).toEqual({ rowId: "a", attributes: { status: "done" } });
  expect(applyKanbanMove(rows, move).map(({ id }) => id)).toEqual(["a", "b", "c"]);
});

test("preview changes only the moved row and preserves hidden rows in global order", () => {
  const next = applyKanbanMove(rows, { rowId: "c", attributes: { status: "done" }, order: { beforeRowId: "b" } });
  expect(next.map(({ id }) => id)).toEqual(["a", "c", "b"]);
  expect(next[0]).toBe(rows[0]);
  expect(next[2]).toBe(rows[1]);
  expect(next[1].attributes.status).toBe("done");
});

test("dragging diagonally updates column, lane and group in one move", () => {
  const move = buildKanbanMove({
    rowId: "a",
    columnGrouping: "status",
    rowGrouping: "priority",
    swimlanes: { field: "track" },
    targetColumnId: "done",
    targetLane: "ios",
    targetGroupKey: "low",
    sorts: [],
  });
  expect(move.attributes).toEqual({ status: "done", track: "ios", priority: "low" });
});

test("a cross-lane drop clears an empty destination and preserves an untargeted group", async () => {
  const input = {
    attributes: ["Status", "Milestone"].map((label) => ({
      id: label.toLowerCase(),
      label,
      type: { kind: "enum" as const, options: [] },
    })),
    settings: {
      ...DEFAULT_KANBAN_RENDERER_SETTINGS,
      columnGrouping: "status",
      rowGrouping: "milestone",
      swimlanes: { field: "track" },
    },
    sorts: [],
  };
  const writes: Record<string, unknown>[] = [];
  const moves = kanbanMoveHandlers({
    ...input,
    onMove: ({ attributes }) => {
      writes.push(attributes);
    },
  });
  await moves.handleBoardMoveItem("a", "No status", { targetGroupKey: "No milestone", targetLane: "ios" });
  await moves.handleBoardMoveItem("a", "todo", { targetLane: "web" });
  expect(writes).toEqual([
    { status: "", milestone: "", track: "ios" },
    { status: "todo", track: "web" },
  ]);
  const changes: Record<string, unknown> = {};
  const fallback = kanbanMoveHandlers({
    ...input,
    onAttributeChange: (_, id, value) => {
      changes[id] = value;
    },
  });
  await fallback.handleBoardMoveItem("a", "todo", { targetGroupKey: "No milestone", targetLane: "" });
  expect(changes).toEqual({ status: "todo", milestone: "", track: "" });
});

test("drops preserve declared option IDs that look like the empty label", async () => {
  const writes: Record<string, unknown>[] = [];
  const moves = kanbanMoveHandlers({
    settings: { ...DEFAULT_KANBAN_RENDERER_SETTINGS, columnGrouping: "status", rowGrouping: "priority" },
    sorts: [],
    attributes: ["Status", "Priority"].map((label) => ({
      id: label.toLowerCase(),
      label,
      type: { kind: "enum" as const, options: [{ label: "Custom", value: `No ${label.toLowerCase()}` }] },
    })),
    onMove: ({ attributes }) => {
      writes.push(attributes);
    },
  });
  await moves.handleBoardMoveItem("a", "No status", { targetGroupKey: "No priority" });
  await moves.handleBoardMoveToGroup("b", "No priority");
  expect(writes).toEqual([{ status: "No status", priority: "No priority" }, { priority: "No priority" }]);
});

test("a free-text group can literally be named No team", async () => {
  const changes: Record<string, unknown> = {};
  const moves = kanbanMoveHandlers({
    settings: { ...DEFAULT_KANBAN_RENDERER_SETTINGS, rowGrouping: "team" },
    sorts: [],
    attributes: [{ id: "team", label: "Team", groupable: true, type: { kind: "string" } }],
    onAttributeChange: (_, id, value) => {
      changes[id] = value;
    },
  });
  await moves.handleBoardMoveToGroup("b", "No team");
  expect(changes).toEqual({ team: "No team" });
});
