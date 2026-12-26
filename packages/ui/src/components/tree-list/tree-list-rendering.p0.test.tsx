import { expect, test } from "bun:test";
import { ChakraProvider } from "@chakra-ui/react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { psTheme } from "@/theme";
import { ListRow } from "../list-row/list-row";
import { TreeListDragProvider } from "./tree-list-drag-provider";
import { buildVirtualRows } from "./tree-list-model";
import { TreeListRow } from "./tree-list-row";
import { TreeListSectionHeader } from "./tree-list-section-header";
import { TreeListSelectionProvider } from "./tree-list-selection-context";
import { TreeListSortable } from "./tree-list-sortable";
import { SortableHost } from "./tree-list-sortable-host";
import { VirtualTreeList } from "./tree-list-virtual";

test("session navigation updates the old and new selection and keeps other row actions current", async () => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const nodes = ["first", "second", "third"].map((id) => ({
    id,
    label: id,
    isNavigable: true,
    canDrag: true,
    canDrop: true,
  }));
  const events: string[] = [];
  const render = (activeNodeId: string) => {
    const onMoveNode = () => {
      events.push(activeNodeId);
    };
    return (
      <ChakraProvider value={psTheme}>
        <TreeListSelectionProvider tree={{ sections: [{ id: "sessions", nodes }], activeNodeId, onMoveNode }}>
          {nodes.map((node) => (
            <TreeListRow
              key={node.id}
              row={{ kind: "node", level: 0, key: node.id, node, sectionId: "sessions" }}
              expandedNodeIds={[]}
              activeNodeId={activeNodeId}
              focusRowId={activeNodeId}
              rowVariant="tree"
              nodeGap="0"
              onRowFocus={() => {}}
              onMoveNode={onMoveNode}
              onNavigate={({ nodeId }) => events.push(`${activeNodeId}/${nodeId}`)}
            />
          ))}
        </TreeListSelectionProvider>
      </ChakraProvider>
    );
  };
  let renderer: ReactTestRenderer | undefined;
  const rows = () => renderer!.root.findAllByType(ListRow).map((row) => row.props);
  try {
    await act(async () => {
      renderer = create(render("first"));
    });
    const before = rows();
    expect(before.map((row) => row.isSelected)).toEqual([true, false, false]);
    await act(async () => renderer!.update(render("second")));
    const after = rows();
    expect(after.map((row) => row.isSelected)).toEqual([false, true, false]);
    expect(after.map((row) => row.tabIndex)).toEqual([-1, 0, -1]);
    expect(after[2] === before[2]).toBe(true);
    after[2].onActivate();
    after[2].onKeyDown({ altKey: true, key: "ArrowUp", preventDefault() {}, stopPropagation() {} });
    expect(events).toEqual(["second/third", "second"]);
  } finally {
    await act(async () => renderer?.unmount());
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});

test("virtual session rows skip unrelated focus, selection and parent updates", async () => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  const observer = globalThis.ResizeObserver;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  const scrollRef = {
    current: Object.assign(new EventTarget(), {
      offsetWidth: 250,
      offsetHeight: 300,
      scrollTop: 0,
      ownerDocument: { defaultView: {} },
      getClientRects: () => [{}],
    }) as unknown as HTMLDivElement,
  };
  const nodes = ["first", "second", "third"].map((id) => ({
    id,
    label: id,
    isNavigable: true,
    isContainer: true,
    children: id === "first" ? [{ id: "child", label: "Child" }] : [],
  }));
  const events: string[] = [];
  const render = (activeNodeId: string[], revision: number, expandedNodeIds: string[] = []) => {
    const sections = [{ id: "sessions", nodes }];
    return (
      <ChakraProvider value={psTheme}>
        <VirtualTreeList
          sections={sections}
          rows={buildVirtualRows(sections, [], expandedNodeIds)}
          expandedNodeIds={expandedNodeIds}
          activeNodeId={activeNodeId}
          scrollRef={scrollRef}
          onNavigate={({ nodeId }) => events.push(`${revision}/${nodeId}`)}
        />
      </ChakraProvider>
    );
  };
  let renderer: ReactTestRenderer | undefined;
  const wrappers = () => renderer!.root.findAllByType(TreeListRow).map((row) => row.props);
  const rows = () => renderer!.root.findAllByType(ListRow).map((row) => row.props);
  try {
    await act(async () => {
      renderer = create(render(["first"], 1));
    });
    const before = wrappers();
    expect(before).toHaveLength(3);
    await act(async () => renderer!.update(render(["second"], 2)));
    const after = wrappers();
    expect(rows().map((row) => row.isSelected)).toEqual([false, true, false]);
    expect(rows().map((row) => row.tabIndex)).toEqual([-1, 0, -1]);
    expect(after[2] === before[2]).toBe(true);
    await act(async () => renderer!.update(render(["second"], 3)));
    expect(wrappers().map((row, i) => row === after[i])).toEqual([true, true, true]);
    rows()[2].onActivate();
    expect(events).toEqual(["3/third"]);
    await act(async () => renderer!.update(render(["second", "third"], 4, ["third"])));
    expect(rows()[2].isSelected).toBe(true);
    expect(rows()[2].isExpanded).toBe(true);
    expect(wrappers()[1] === after[1]).toBe(true);
    nodes[0] = { ...nodes[0]!, label: "Renamed" };
    await act(async () => renderer!.update(render(["second", "third"], 5)));
    expect(rows()[0].label).toBe("Renamed");
    expect(rows()[2].isExpanded).toBe(false);
    expect(wrappers()[1] === after[1]).toBe(true);
    // Expanding a sibling changes the measured positions below it, not the content.
    await act(async () => renderer!.update(render(["second", "third"], 6, ["first"])));
    expect(rows().map((row) => row.label)).toEqual(["Renamed", "Child", "second", "third"]);
    expect(wrappers()[2] === after[1]).toBe(true);
    await act(async () => renderer!.update(render(["second", "third"], 7)));
    expect(rows().map((row) => row.label)).toEqual(["Renamed", "second", "third"]);
    expect(wrappers()[1] === after[1]).toBe(true);
    rows()[1].onActivate();
    expect(events.at(-1)).toBe("7/second");
  } finally {
    await act(async () => renderer?.unmount());
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
    globalThis.ResizeObserver = observer;
  }
});

test("collapsing a pinned group leaves sibling groups intact and their handlers current", async () => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const sections = ["first", "second"].map((id) => ({
    id,
    label: id,
    nodes: [{ id: `${id}-node`, label: id, children: [{ id: `${id}-child`, label: "Child" }] }],
  }));
  const events: string[] = [];
  const render = (revision: number, expandedSectionIds: string[], expandedNodeIds: string[], activeNodeId?: string) => (
    <ChakraProvider value={psTheme}>
      <TreeListDragProvider sections={sections}>
        <TreeListSortable
          sections={sections}
          expandedSectionIds={expandedSectionIds}
          expandedNodeIds={expandedNodeIds}
          activeNodeId={activeNodeId}
          onToggleSection={(id) => events.push(`${revision}/${id}`)}
        />
      </TreeListDragProvider>
    </ChakraProvider>
  );
  let renderer: ReactTestRenderer | undefined;
  const headers = () => renderer!.root.findAllByType(TreeListSectionHeader).map((header) => header.props);
  const rows = () => renderer!.root.findAllByType(ListRow).map((row) => row.props);
  try {
    await act(async () => {
      renderer = create(render(1, ["first", "second"], ["first-node", "second-node"]));
    });
    const before = headers();
    expect(before).toHaveLength(2);
    await act(async () => renderer!.update(render(2, ["second"], ["second-node"])));
    expect(headers()[0].expanded).toBe(false);
    expect(headers()[1] === before[1]).toBe(true);
    headers()[1].onToggle();
    expect(events).toEqual(["2/second"]);
    await act(async () => renderer!.update(render(3, ["second"], ["second-node"], "second-child")));
    expect(rows().at(-1).isSelected).toBe(true);
    expect(rows().at(-1).tabIndex).toBe(0);
    await act(async () => renderer!.update(render(4, ["second"], [])));
    expect(rows()[2].isExpanded).toBe(false);
    expect(rows().at(-1).tabIndex).toBe(-1);
  } finally {
    await act(async () => renderer?.unmount());
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});

test("a reorderable row dropped outside every tree reaches the host's outside-drop handler", async () => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const node = { id: "session", label: "Session", isNavigable: true, canDrag: true, canDrop: true };
  const sections = [{ id: "sessions", nodes: [node] }];
  const drops: string[] = [];
  let renderer: ReactTestRenderer | undefined;
  try {
    await act(async () => {
      renderer = create(
        <ChakraProvider value={psTheme}>
          <TreeListDragProvider
            sections={sections}
            onDropOutside={(dropped, point) => {
              drops.push(`${dropped.id}@${point.x},${point.y}`);
              return true;
            }}
          >
            <TreeListRow
              row={{ kind: "node", level: 0, key: node.id, node, sectionId: "sessions" }}
              expandedNodeIds={[]}
              rowVariant="tree"
              nodeGap="0"
              onRowFocus={() => {}}
              onMoveNode={() => drops.push("moved")}
            />
          </TreeListDragProvider>
        </ChakraProvider>,
      );
    });
    const source = renderer!.root.find(
      (element) => typeof element.props.onDragEnd === "function" && element.props.draggable === true,
    );
    let hit = "DIV";
    const createElement = () => ({
      dataset: {},
      style: {},
      setAttribute() {},
      removeAttribute() {},
      querySelectorAll: () => [],
      append() {},
      remove() {},
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 28 }),
    });
    const page = Object.assign(new EventTarget(), {
      elementFromPoint: () => ({ tagName: hit }),
      createElement,
      body: createElement(),
      defaultView: { requestAnimationFrame() {} },
    });
    const target = {
      ownerDocument: page,
      offsetHeight: 28,
      closest: () => null,
      cloneNode: createElement,
      getBoundingClientRect: () => ({ left: 0, top: 0, right: 200, bottom: 28, width: 200, height: 28 }),
    };
    const dataTransfer = { setData() {}, getData: () => "", dropEffect: "none", effectAllowed: "" };
    const drag = () => source.props.onDragStart({ currentTarget: target, dataTransfer });
    const end = (x: number, y: number) =>
      source.props.onDragEnd({ currentTarget: target, dataTransfer, clientX: x, clientY: y });
    const release = (x: number, y: number, claimed = false) => {
      const over = new Event("dragover", { cancelable: true });
      if (claimed) over.preventDefault();
      page.dispatchEvent(over);
      if (over.defaultPrevented && !claimed)
        page.dispatchEvent(Object.assign(new Event("drop", { cancelable: true }), { clientX: x, clientY: y }));
    };
    // A release on the page outside every tree is a drop the host receives.
    drag();
    release(300, 40);
    end(300, 40);
    // A drop zone that claims the drag keeps it, and Escape outside a frame cancels without a drop.
    drag();
    release(5, 5, true);
    end(5, 5);
    drag();
    end(6, 6);
    // Frames swallow drag events, so a release over one is only seen when the drag ends.
    hit = "IFRAME";
    drag();
    end(7, 8);
    // Once the drag ends, the page no longer accepts it.
    release(9, 9);
    expect(drops).toEqual(["session@300,40", "session@7,8"]);
  } finally {
    await act(async () => renderer?.unmount());
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});

test("a row the host moves by native drag is not also a pointer reorder handle", async () => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const sections = [
    {
      id: "pinned",
      nodes: [
        { id: "pinned-session", label: "Pinned", isNavigable: true, canDrag: true, canDrop: true },
        { id: "shortcut", label: "Shortcut", isNavigable: true },
      ],
    },
  ];
  let renderer: ReactTestRenderer | undefined;
  try {
    await act(async () => {
      renderer = create(
        <ChakraProvider value={psTheme}>
          <TreeListDragProvider sections={sections} onReorderNodes={() => {}}>
            <TreeListSortable sections={sections} onMoveNode={() => {}} onReorderNodes={() => {}} />
          </TreeListDragProvider>
        </ChakraProvider>,
      );
    });
    const reorderable = Object.fromEntries(
      renderer!.root.findAllByType(SortableHost).map((host) => [host.props.id, host.props.disabled !== true]),
    );
    // A pointer reorder would capture the pinned row's drag and drop it back on itself.
    expect(reorderable).toMatchObject({ "pinned-session": false, shortcut: true });
  } finally {
    await act(async () => renderer?.unmount());
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});
