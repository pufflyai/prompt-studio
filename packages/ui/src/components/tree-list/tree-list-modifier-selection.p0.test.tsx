import { expect, test } from "bun:test";
import { ChakraProvider } from "@chakra-ui/react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { psTheme } from "@/theme";
import { ListRow } from "../list-row/list-row";
import { TreeListRow } from "./tree-list-row";
import { TreeListSelectionProvider } from "./tree-list-selection-context";

test("modifier selection selects with Shift and Cmd while a plain click keeps opening rows", async () => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const nodes = ["a", "b", "c", "d"].map((id) => ({ id, label: id, isNavigable: true }));
  let active: string[] = ["a"];
  const selections: string[][] = [];
  const render = () => (
    <ChakraProvider value={psTheme}>
      <TreeListSelectionProvider
        tree={{
          sections: [{ id: "files", nodes }],
          activeNodeId: active,
          modifierSelection: true,
          onSelectionChange: (ids) => selections.push(ids),
        }}
      >
        {nodes.map((node) => (
          <TreeListRow
            key={node.id}
            row={{ kind: "node", level: 0, key: node.id, node, sectionId: "files" }}
            expandedNodeIds={[]}
            activeNodeId={active}
            rowVariant="tree"
            nodeGap="0"
            onRowFocus={() => {}}
          />
        ))}
      </TreeListSelectionProvider>
    </ChakraProvider>
  );
  let renderer: ReactTestRenderer | undefined;
  const event = (extra: object) => {
    const target = {};
    const value = {
      defaultPrevented: false,
      preventDefault() {
        value.defaultPrevented = true;
      },
      stopPropagation() {},
      target,
      currentTarget: target,
      ...extra,
    };
    return value;
  };
  const click = (index: number, keys = {}) => {
    const value = event(keys);
    renderer!.root.findAllByType(ListRow)[index]!.props.onClick(value);
    return value.defaultPrevented;
  };
  try {
    await act(async () => {
      renderer = create(render());
    });
    // The open row anchors the first range. A prevented click never opens or expands the row.
    expect(click(2, { shiftKey: true })).toBe(true);
    expect(selections.at(-1)).toEqual(["a", "b", "c"]);
    expect(click(3, { metaKey: true })).toBe(true);
    expect(selections.at(-1)).toEqual(["a", "d"]);
    // A plain click opens the row, clears the selection and starts the next range.
    expect(click(1)).toBe(false);
    expect(selections.at(-1)).toEqual([]);
    click(3, { shiftKey: true });
    expect(selections.at(-1)).toEqual(["b", "c", "d"]);

    active = ["b", "c", "d"];
    await act(async () => renderer!.update(render()));
    const escapeKey = event({ key: "Escape" });
    renderer!.root.findAllByType(ListRow)[1]!.props.onKeyDown(escapeKey);
    expect(escapeKey.defaultPrevented).toBe(true);
    expect(selections.at(-1)).toEqual([]);
    const enter = event({ key: "Enter" });
    renderer!.root.findAllByType(ListRow)[1]!.props.onKeyDown(enter);
    expect(enter.defaultPrevented).toBe(false);
  } finally {
    await act(async () => renderer?.unmount());
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});
