import { expect, test } from "bun:test";
import { ChakraProvider } from "@chakra-ui/react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { psTheme } from "@/theme";
import { ListRow } from "../list-row/list-row";
import { buildVirtualRows } from "./tree-list-model";
import { TreeListRow } from "./tree-list-row";
import { TreeListSelectionProvider } from "./tree-list-selection-context";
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
