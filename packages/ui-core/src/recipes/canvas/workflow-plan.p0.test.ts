import { expect, test } from "bun:test";
import { canConnectWorkflow, type WorkflowNode, workflowPlan } from "./workflow-plan";

const nodes: WorkflowNode[] = [
  { id: "trigger", title: "Start", kind: "trigger", x: 0, y: 0 },
  { id: "tool", title: "Check", kind: "tool", x: 0, y: 0 },
  { id: "action", title: "Finish", kind: "action", x: 0, y: 0 },
];

test("workflow plans run reachable nodes in dependency order", () => {
  expect(workflowPlan(nodes, [{ from: "trigger", to: "tool" }])?.map(({ id }) => id)).toEqual(["trigger", "tool"]);
  expect(
    workflowPlan(nodes, [
      { from: "tool", to: "action" },
      { from: "trigger", to: "tool" },
    ])?.map(({ id }) => id),
  ).toEqual(["trigger", "tool", "action"]);
});

test("connections reject loops, duplicates, and inputs on triggers", () => {
  const edges = [
    { from: "trigger", to: "tool" },
    { from: "tool", to: "action" },
  ];
  expect(canConnectWorkflow(nodes, edges, "action", "tool")).toBe(false);
  expect(canConnectWorkflow(nodes, edges, "action", "trigger")).toBe(false);
  expect(canConnectWorkflow(nodes, edges, "tool", "action")).toBe(false);
  expect(canConnectWorkflow(nodes, edges, "trigger", "action")).toBe(true);
});
