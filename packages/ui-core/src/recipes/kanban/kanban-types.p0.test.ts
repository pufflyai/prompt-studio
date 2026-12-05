import { describe, expect, test } from "bun:test";
import { type KanbanItem, moveKanbanItem } from "./kanban-types";

const items: KanbanItem<"todo" | "done">[] = [
  { id: "draft", title: "Draft", stage: "todo", priority: "Normal", owner: "Ari" },
  { id: "review", title: "Review", stage: "todo", priority: "Normal", owner: "Mira" },
  { id: "sign-off", title: "Sign off", stage: "done", priority: "High", owner: "Ari" },
];

describe("moving Kanban items", () => {
  test("moves into another stage at the requested position", () => {
    const moved = moveKanbanItem(items, "draft", "done", { targetId: "sign-off", edge: "after" });
    expect(moved.map(({ id, stage }) => [id, stage])).toEqual([
      ["review", "todo"],
      ["sign-off", "done"],
      ["draft", "done"],
    ]);
  });

  test("reorders an ungrouped list across stages and preserves the item's stage", () => {
    const moved = moveKanbanItem(items, "sign-off", "done", { targetId: "draft", edge: "before" });
    expect(moved.map(({ id }) => id)).toEqual(["sign-off", "draft", "review"]);
    expect(moved[0]).toBe(items[2]);
    expect(moveKanbanItem(items, "draft", "todo", { targetId: "review", edge: "before" })).toBe(items);
  });
});
