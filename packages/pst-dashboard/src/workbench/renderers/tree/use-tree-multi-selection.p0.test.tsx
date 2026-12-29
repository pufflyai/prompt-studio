import { expect, test } from "bun:test";
import type { TreeListNode } from "@pstdio/ui";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { createWorkbench, type TreeNode, type TreeViewSection } from "../../model";
import { resolveTreeMultiSelection, useTreeMultiSelection } from "./use-tree-multi-selection";

const batches: unknown[][] = [];
const row = (id: string, children?: TreeNode[]): TreeNode => ({
  id,
  label: id,
  rowVariant: "file",
  canDrag: true,
  canDrop: true,
  children,
  contextMenuActions: [
    {
      id: "delete",
      label: "Delete",
      args: { path: id },
      batchDelete: { commandId: id === "other" ? "remove" : "delete", run: async (args) => void batches.push(args) },
    },
  ],
});
const body: TreeViewSection[] = [
  {
    id: "files",
    nodes: [row("open.md"), row("src", [row("src/a.ts"), row("src/b.ts")]), row("notes.md"), row("other")],
  },
];
const rows = (expandedNodeIds: string[]) => ({ sections: body, childrenByNodeId: {}, expandedNodeIds });

test("a selection covers a folder's contents once and leaves out rows that are not on screen", () => {
  const all = ["src", "src/a.ts", "notes.md"];
  const open = resolveTreeMultiSelection(rows(["src"]), all);
  expect(open.selected).toEqual(all);
  expect(open.roots.map((node) => node.id)).toEqual(["src", "notes.md"]);
  expect([...open.covered]).toEqual(["src", "src/a.ts", "src/b.ts", "notes.md"]);
  expect(resolveTreeMultiSelection(rows([]), ["src/a.ts", "notes.md"]).selected).toEqual(["notes.md"]);
  const fixed = [{ id: "files", nodes: [{ id: "a", label: "a", rowVariant: "file" as const }] }];
  expect(resolveTreeMultiSelection({ ...rows([]), sections: fixed }, ["a"]).selectable).toBe(false);
});

test("deleting and dragging a selected row act on the whole selection", async () => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const workbench = createWorkbench();
  const moves: unknown[] = [];
  let saves = true;
  let result!: ReturnType<typeof useTreeMultiSelection>;
  let renderer: ReactTestRenderer | undefined;
  const Probe = ({ scope }: { scope: string }) => {
    result = useTreeMultiSelection({
      workbench,
      scope,
      rows: rows(["src"]),
      sections: body as never,
      activeNodeId: "open.md",
      moveNode: async (source, target) => {
        moves.push([source, target]);
        return saves;
      },
    });
    return null;
  };
  const nodes = () => result.sections[0]!.nodes as TreeListNode[];
  try {
    await act(async () => {
      renderer = create(<Probe scope="one" />);
    });
    expect(result.activeNodeId).toBe("open.md");
    await act(async () => result.onSelectionChange!(["open.md", "src", "src/a.ts"]));
    expect(result.activeNodeId).toEqual(["open.md", "src", "src/a.ts"]);

    expect(nodes()[1]!.contextMenuItems).toMatchObject([{ label: "Delete 2 items" }]);
    expect(nodes()[2]!.contextMenuItems).toBeUndefined();
    nodes()[1]!.contextMenuItems![0]!.onAction!();
    // The open document goes last, because deleting it navigates away.
    expect(batches).toEqual([[{ path: "src" }, { path: "open.md" }]]);

    result.onMoveNode!("open.md", "src/b.ts", "before");
    expect(moves).toEqual([]);
    saves = false;
    result.onMoveNode!("open.md", "notes.md", "before");
    await Bun.sleep(0);
    // A failed move stops the rest instead of leaving them queued.
    expect(moves.splice(0)).toEqual([["open.md", "notes.md"]]);
    saves = true;
    result.onMoveNode!("open.md", "notes.md", "before");
    await Bun.sleep(0);
    expect(moves).toEqual([
      ["open.md", "notes.md"],
      ["src", "notes.md"],
    ]);
    result.onMoveNode!("notes.md", "src", "inside");
    expect(moves.at(-1)).toEqual(["notes.md", "src"]);

    // Rows deleted by different commands cannot share one question, and a single row keeps its own menu.
    await act(async () => result.onSelectionChange!(["notes.md", "other"]));
    expect(nodes()[2]!.contextMenuItems).toBeUndefined();
    await act(async () => result.onSelectionChange!(["notes.md"]));
    expect(nodes()[2]!.contextMenuItems).toBeUndefined();

    await act(async () => renderer!.update(<Probe scope="two" />));
    expect(result.activeNodeId).toBe("open.md");
  } finally {
    await act(async () => renderer?.unmount());
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
    await workbench.dispose();
  }
});
