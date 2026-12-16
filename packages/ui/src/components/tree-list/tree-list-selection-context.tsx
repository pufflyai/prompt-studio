import { Component, createContext, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import type { TreeListProps } from "./tree-list";
import { buildVirtualRows } from "./tree-list-model";
import { selectTreeListNodes, treeListSiblingMove } from "./tree-list-selection";

interface TreeListSelection {
  select(id: string, event: MouseEvent<HTMLElement> | KeyboardEvent<HTMLElement>, fromId?: string): void;
  keyDown(id: string, event: KeyboardEvent<HTMLElement>): void;
}
export const TreeListSelectionContext = createContext<TreeListSelection | undefined>(undefined);
export const TreeListMoveContext = createContext<TreeListSelection["keyDown"] | undefined>(undefined);

// These contexts expose commands. Changing the active session must not notify every row.
export class TreeListSelectionProvider extends Component<{ tree: TreeListProps; children: ReactNode }> {
  private anchor?: string;

  private select: TreeListSelection["select"] = (id, event, fromId) => {
    const { tree } = this.props;
    const selectedIds = [tree.activeNodeId ?? []].flat();
    event.preventDefault();
    let ids: string[] = [];
    if (event.shiftKey) {
      this.anchor ??= selectedIds[0] ?? fromId ?? id;
      const rows = buildVirtualRows(tree.sections, tree.expandedSectionIds ?? [], tree.expandedNodeIds ?? []);
      ids = rows.flatMap((row) => (row.kind === "node" && !row.node.disabled ? [row.node.id] : []));
    } else this.anchor = id;
    tree.onSelectionChange?.(selectTreeListNodes(ids, selectedIds, id, this.anchor, event));
  };

  private move: TreeListSelection["keyDown"] = (id, event) => {
    const { tree } = this.props;
    if (event.target !== event.currentTarget) return;
    if (event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
      event.preventDefault();
      event.stopPropagation();
      const move = treeListSiblingMove(
        tree.sections,
        id,
        event.key === "ArrowUp" ? -1 : 1,
        tree.moveSelection ? [tree.activeNodeId ?? []].flat() : [],
      );
      if (move) tree.onMoveNode?.(move.source, move.target, move.position);
    }
  };
  private keyDown: TreeListSelection["keyDown"] = (id, event) => {
    if (event.target !== event.currentTarget) return;
    if (event.key === " " || event.key === "Enter") this.select(id, event);
  };
  private selection = { select: this.select, keyDown: this.keyDown };

  render() {
    const { tree, children } = this.props;
    return (
      <TreeListMoveContext value={tree.onMoveNode ? this.move : undefined}>
        <TreeListSelectionContext value={tree.onSelectionChange ? this.selection : undefined}>
          {children}
        </TreeListSelectionContext>
      </TreeListMoveContext>
    );
  }
}
