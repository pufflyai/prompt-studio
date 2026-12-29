import { Component, createContext, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import type { TreeListProps } from "./tree-list";
import { buildVirtualRows } from "./tree-list-model";
import { selectTreeListNodes, treeListSiblingMove } from "./tree-list-selection";

interface TreeListSelection {
  /** Plain clicks still open or expand rows. */
  modifierOnly: boolean;
  click(id: string, event: MouseEvent<HTMLElement>): void;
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
      const rows = buildVirtualRows(tree.sections, tree.expandedSectionIds ?? [], tree.expandedNodeIds ?? []);
      ids = rows.flatMap((row) => (row.kind === "node" && !row.node.disabled ? [row.node.id] : []));
      // A renamed, removed or collapsed anchor cannot start a range.
      if (!this.anchor || !ids.includes(this.anchor))
        this.anchor = selectedIds.find((selected) => ids.includes(selected)) ?? fromId ?? id;
    } else this.anchor = id;
    tree.onSelectionChange?.(selectTreeListNodes(ids, selectedIds, id, this.anchor, event));
  };

  private move: TreeListSelection["keyDown"] = (id, event) => {
    const { tree } = this.props;
    if (event.target !== event.currentTarget) return;
    if (event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
      event.preventDefault();
      event.stopPropagation();
      // Several selected rows can come from different parents, so a sibling step has no single meaning.
      if (tree.modifierSelection && tree.onSelectionChange && [tree.activeNodeId ?? []].flat().length > 1) return;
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
    const activates = event.key === " " || event.key === "Enter";
    if (!this.props.tree.modifierSelection) {
      if (activates) this.select(id, event);
      return;
    }
    if (activates) this.clear(id);
    if (event.key !== "Escape" || [this.props.tree.activeNodeId ?? []].flat().length < 2) return;
    event.preventDefault();
    event.stopPropagation();
    this.clear(id);
  };
  private clear = (id: string) => {
    this.anchor = id;
    this.props.tree.onSelectionChange?.([]);
  };
  private click: TreeListSelection["click"] = (id, event) => {
    if (this.props.tree.modifierSelection && !event.shiftKey && !event.metaKey && !event.ctrlKey) this.clear(id);
    else this.select(id, event);
  };
  private commands = { select: this.select, keyDown: this.keyDown, click: this.click };
  private selection = { ...this.commands, modifierOnly: false };
  private modifierSelection = { ...this.commands, modifierOnly: true };

  render() {
    const { tree, children } = this.props;
    const selection = tree.modifierSelection ? this.modifierSelection : this.selection;
    return (
      <TreeListMoveContext value={tree.onMoveNode ? this.move : undefined}>
        <TreeListSelectionContext value={tree.onSelectionChange ? selection : undefined}>
          {children}
        </TreeListSelectionContext>
      </TreeListMoveContext>
    );
  }
}
