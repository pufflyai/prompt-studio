import { describe, expect, test } from "bun:test";
import { createWorkbench, getWorkbenchRenderers } from "../../model";
import {
  createToggleTreeNode,
  createToggleTreeSection,
  shouldSelectTreeNodeForNavigationTarget,
} from "./tree-view-navigation";

describe("shouldSelectTreeNodeForNavigationTarget", () => {
  test("does not select command-only navigation targets", () => {
    expect(
      shouldSelectTreeNodeForNavigationTarget({
        kind: "command",
        commandId: "workbench.openCommandPalette",
      }),
    ).toBe(false);
  });

  test("selects navigation targets that open durable workbench content", () => {
    expect(
      shouldSelectTreeNodeForNavigationTarget({
        kind: "page",
        page: { extensionId: "pstdio.test", kind: "page", id: "tickets" },
      }),
    ).toBe(true);
    expect(
      shouldSelectTreeNodeForNavigationTarget({
        kind: "panel",
        panel: { extensionId: "pstdio.test", kind: "placement", id: "tickets" },
      }),
    ).toBe(true);
  });
});

test("reused tree actions toggle the latest scoped group and node expansion", () => {
  const workbench = createWorkbench();
  const trees = getWorkbenchRenderers(workbench);
  trees.registerTreeRenderer({ id: "nav", title: "Nav", getBody: () => [], getChildren: () => [] });
  const stateScope = "sessions";
  const toggleSection = createToggleTreeSection(workbench, "nav", stateScope);
  const loaded: string[] = [];
  const toggleNode = createToggleTreeNode({
    workbench,
    treeViewId: "nav",
    stateScope,
    body: [{ id: "group", nodes: [{ id: "node", label: "Folder", collapsible: true }] }],
    header: [],
    footer: [],
    childrenByNodeId: {},
    loadChildren: (node) => loaded.push(node.id),
  });
  const state = () => trees.getTreeState("nav", stateScope);
  toggleSection("group");
  toggleNode("node");
  expect(state().expandedSectionIds).toEqual(["group"]);
  expect(state().expandedNodeIds).toEqual(["node"]);
  toggleNode("node");
  toggleSection("group");
  expect(state().expandedSectionIds).toEqual([]);
  expect(state().expandedNodeIds).toEqual([]);
  expect(loaded).toEqual(["node"]);
});
