import { describe, expect, test } from "bun:test";
import { getTreeListOrderStore, type TreeListNode } from "@pstdio/ui";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { addRegionNodeVisibilityContextMenuItems, useTreeViewCustomization } from "./use-tree-view-customization";

test("a nested Sidenav follows an extension item's saved placement in a project group", async () => {
  const root = "mode:pstdio:project";
  const nested = "page:test:details";
  const storageKey = "nested-sidenav-placement";
  const group = { id: "shortcuts", label: "Project shortcuts", moveScope: root };
  const groupOrder = getTreeListOrderStore(storageKey).getState();
  groupOrder.addGroup(group, ["navigation.header"]);
  groupOrder.setNodeOrder("navigation.header", ["home", "search"]);
  groupOrder.setNodeOrder(group.id, ["home"]);

  let layout: ReturnType<typeof useTreeViewCustomization> | undefined;
  const Sidenav = ({ active }: { active: string }) => {
    layout = useTreeViewCustomization(
      storageKey,
      {
        headerSections: [
          {
            id: "navigation.header",
            moveScope: root,
            nodes: [
              { id: "home", label: "Home", moveScope: root },
              { id: "search", label: "Search", moveScope: root },
            ],
          },
        ],
        sections: [],
        footerSections: [],
      },
      { visibleIcon: "eye", hiddenIcon: "eye-off" },
      {
        allowGroups: true,
        groupScope: { root, active },
        pinnedOnlyNodeIds: new Set(active === root ? [] : ["home", "search"]),
      },
    );
    return null;
  };
  const rowIds = (sections: NonNullable<typeof layout>["visibleHeaderSections"] | undefined) =>
    sections?.flatMap(({ nodes }) => nodes.map(({ id }) => id));
  let renderer: ReactTestRenderer | undefined;
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  try {
    await act(async () => {
      renderer = create(createElement(Sidenav, { active: root }));
    });
    expect(rowIds(layout?.visibleHeaderSections)).toEqual(["search"]);
    expect(layout?.visibleSections).toContainEqual(
      expect.objectContaining({ label: group.label, nodes: [expect.objectContaining({ id: "home" })] }),
    );

    await act(async () => renderer!.update(createElement(Sidenav, { active: nested })));
    expect(rowIds(layout?.visibleHeaderSections)).toEqual(["search"]);
    expect(rowIds(layout?.visibleSections)).toEqual([]);

    await act(async () => groupOrder.setSectionSlot(group.id, "footer"));
    expect(rowIds(layout?.visibleHeaderSections)).toEqual(["search"]);
    expect(layout?.visibleFooterSections).toMatchObject([
      { id: group.id, canReorder: false, nodes: [{ id: "home", canReorder: false }] },
    ]);
    expect(layout?.visibleFooterSections[0]?.label).toBeUndefined();

    await act(async () => renderer!.update(createElement(Sidenav, { active: root })));
    expect(layout?.visibleFooterSections).toMatchObject([{ label: group.label, nodes: [{ id: "home" }] }]);
  } finally {
    await act(async () => renderer?.unmount());
    groupOrder.reset();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});

test("rows the renderer moves itself follow its order instead of a saved local order", async () => {
  const storageKey = "host-moved-session-order";
  getTreeListOrderStore(storageKey).getState().setNodeOrder("sessions", ["s3", "s1", "s2"]);
  let layout: ReturnType<typeof useTreeViewCustomization> | undefined;
  const Sessions = ({ hostMoved }: { hostMoved?: ReadonlySet<string> }) => {
    layout = useTreeViewCustomization(
      storageKey,
      {
        headerSections: [],
        sections: [{ id: "sessions", nodes: ["s1", "s2", "s3"].map((id) => ({ id, label: id, canDrag: true })) }],
        footerSections: [],
      },
      { visibleIcon: "eye", hiddenIcon: "eye-off" },
      { hostMovedNodeIds: hostMoved },
    );
    return null;
  };
  const order = () => layout?.visibleSections.flatMap(({ nodes }) => nodes.map(({ id }) => id));
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  let renderer: ReactTestRenderer | undefined;
  try {
    await act(async () => {
      renderer = create(createElement(Sessions, {}));
    });
    expect(order()).toEqual(["s3", "s1", "s2"]);
    await act(async () => renderer!.update(createElement(Sessions, { hostMoved: new Set(["s1", "s2", "s3"]) })));
    expect(order()).toEqual(["s1", "s2", "s3"]);
  } finally {
    await act(async () => renderer?.unmount());
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});

describe("addRegionNodeVisibilityContextMenuItems", () => {
  const icons = { visibleIcon: "eye", hiddenIcon: "eye-off" };

  test("adds row context toggles for hideable region nodes", () => {
    const toggled: Array<{ id: string; hiddenByDefault: boolean }> = [];
    const [node] = addRegionNodeVisibilityContextMenuItems(
      [
        {
          id: "search",
          label: "Search",
          canHide: true,
          contextMenuItems: [{ id: "inspect", label: "Inspect" }],
        },
      ],
      {},
      { onToggleNode: (id, hiddenByDefault) => toggled.push({ id, hiddenByDefault }) },
      icons,
    );

    expect(node.contextMenuItems?.map((item) => item.id)).toEqual(["inspect", "tree-visibility:search"]);
    expect(node.contextMenuItems?.[1]?.separatorBefore).toBe(true);

    node.contextMenuItems?.[1]?.onAction?.();

    expect(toggled).toEqual([{ id: "search", hiddenByDefault: false }]);
  });

  test("leaves fixed region nodes unchanged", () => {
    const nodes: TreeListNode[] = [{ id: "fixed", label: "Fixed" }];

    expect(addRegionNodeVisibilityContextMenuItems(nodes, {}, { onToggleNode: () => {} }, icons)).toBe(nodes);
  });
});
