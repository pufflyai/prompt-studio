import { useLocaleContext } from "@chakra-ui/react";
import { type KeyboardEvent, useContext, useEffect, useRef, useState } from "react";
import { findRecoveryTarget, useTypeahead } from "@/utils/roving-focus";
import {
  findTreeListTypeaheadRow,
  getFocusableRows,
  getRowFocusId,
  isFocusableRow,
  resolveTreeListFocusRowId,
  resolveTreeListKeyboardNavigation,
  type VirtualRow,
} from "./tree-list-model";
import { TreeListSelectionContext } from "./tree-list-selection-context";

export const findRowElement = (root: HTMLElement | null, focusId: string) => {
  if (!root) return null;
  const elements = root.querySelectorAll<HTMLElement>("[data-tree-list-focus-id]");
  return [...elements].find((element) => element.dataset.treeListFocusId === focusId) ?? null;
};

const findFocusedRowId = (root: HTMLElement | null, target: EventTarget | null) => {
  if (!root || !(target instanceof HTMLElement) || !root.contains(target)) return undefined;
  return target.closest<HTMLElement>("[data-tree-list-focus-id]")?.dataset.treeListFocusId;
};

const isTextEditingTarget = (target: EventTarget | null) => {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  return ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
};

const getRowIndex = (rows: VirtualRow[], focusId: string) =>
  rows.findIndex((row) => isFocusableRow(row) && getRowFocusId(row) === focusId);

const isRangeNavigation = (event: KeyboardEvent<HTMLElement>) =>
  event.shiftKey &&
  !event.altKey &&
  !event.ctrlKey &&
  !event.metaKey &&
  (event.key === "ArrowUp" || event.key === "ArrowDown");

const adjacentNode = (rows: VirtualRow[], current: string | undefined, key: string) => {
  const ids = rows.flatMap((row) => (row.kind === "node" && !row.node.disabled ? [row.node.id] : []));
  return ids[ids.indexOf(current ?? "") + (key === "ArrowUp" ? -1 : 1)];
};

export const useTreeListKeyboardNavigation = (input: {
  rows: VirtualRow[];
  activeNodeId?: string | string[] | null;
  expandedNodeIds: string[];
  onToggleNode?: (nodeId: string) => void;
  onToggleSection?: (sectionId: string) => void;
  scrollToRow?: (index: number) => void;
}) => {
  const { rows, activeNodeId, expandedNodeIds, onToggleNode, onToggleSection, scrollToRow } = input;
  const selection = useContext(TreeListSelectionContext);
  const { dir } = useLocaleContext();
  const typeahead = useTypeahead();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const focusedElement = useRef<HTMLElement | null>(null);
  const [focusedRowId, setFocusedRowId] = useState<string>();
  const [pendingFocusRowId, setPendingFocusRowId] = useState<string>();
  const focusRowId = resolveTreeListFocusRowId(focusedRowId, activeNodeId, rows);
  const focusableRows = JSON.stringify(
    getFocusableRows(rows).map((row) => ({
      id: getRowFocusId(row),
      section: row.sectionId,
      level: row.kind === "node" ? row.level : 0,
      parent: row.kind === "node" ? row.parentNodeId : undefined,
    })),
  );

  const previousFocusableIds = useRef<string[]>([]);
  useEffect(() => {
    const previousIds = previousFocusableIds.current;
    const ids = (JSON.parse(focusableRows) as { id: string }[]).map((row) => row.id);
    previousFocusableIds.current = ids;
    if (!focusedRowId) return;
    const previous = focusedElement.current;
    // Removal or reparenting unmounts the focused row. Recover only when that left focus on the document body.
    const lostFocus = Boolean(
      previous &&
        !previous.isConnected &&
        previous.ownerDocument.hasFocus() &&
        previous.ownerDocument.activeElement === previous.ownerDocument.body,
    );
    if (!ids.includes(focusedRowId)) {
      setFocusedRowId(undefined);
      if (!lostFocus) return;
      focusedElement.current = null;
      const neighbour = findRecoveryTarget(previousIds, ids, focusedRowId);
      if (neighbour) {
        setFocusedRowId(neighbour);
        // The neighbor of a row dragged out of the list may be far from the part in view.
        findRowElement(rootRef.current, neighbour)?.focus({ preventScroll: true });
      }
      return;
    }
    if (!previous || previous.isConnected) return;
    focusedElement.current = null;
    if (lostFocus) findRowElement(rootRef.current, focusedRowId)?.focus();
  }, [focusedRowId, focusableRows]);

  useEffect(() => {
    const root = rootRef.current;
    if (!pendingFocusRowId || !root) return;
    const focusMountedRow = () => {
      const element = findRowElement(root, pendingFocusRowId);
      if (!element) return;
      element.focus();
      setPendingFocusRowId(undefined);
    };
    // Virtual rows mount after scrolling and measurement, rather than after a fixed frame count.
    const observer = new MutationObserver(focusMountedRow);
    observer.observe(root, { childList: true, subtree: true });
    focusMountedRow();
    return () => observer.disconnect();
  }, [pendingFocusRowId]);

  const focusRow = (rowId: string) => {
    setPendingFocusRowId(undefined);
    setFocusedRowId(rowId);
    const element = findRowElement(rootRef.current, rowId);
    if (element) {
      element.focus();
      return;
    }

    const rowIndex = getRowIndex(rows, rowId);
    if (rowIndex === -1) return;
    scrollToRow?.(rowIndex);
    setPendingFocusRowId(rowId);
  };

  const findByTyping = (event: KeyboardEvent<HTMLElement>, currentRowId: string | undefined) => {
    const query = typeahead(event);
    if (query === undefined) return;
    const match = findTreeListTypeaheadRow(rows, currentRowId, query);
    // A space that joins a query must not also activate the row.
    if (match !== undefined || event.key === " ") event.preventDefault();
    if (match !== undefined) focusRow(match);
  };

  // Rows act on Space themselves (activate, select, open a menu) before the root sees it. A space that joins a
  // query ("new s") belongs to the query, so take it on the way down, before it reaches the row.
  // Only on the row itself: a control inside a row, or a menu portaled from one, keeps its own Space.
  const handleKeyDownCapture = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== " " || !typeahead.active()) return;
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const rowId = findFocusedRowId(rootRef.current, event.target);
    if (!rowId || (event.target as HTMLElement).dataset.treeListFocusId !== rowId) return;
    findByTyping(event, rowId);
    event.preventDefault();
    event.stopPropagation();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.defaultPrevented || isTextEditingTarget(event.target)) return;
    if (selection && isRangeNavigation(event)) {
      const current = findFocusedRowId(rootRef.current, event.target) ?? focusRowId;
      const target = adjacentNode(rows, current, event.key);
      if (target) {
        selection.select(target, event, current);
        focusRow(target);
      }
      return;
    }
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;

    const currentRowId = findFocusedRowId(rootRef.current, event.target) ?? focusRowId;
    const navigation = resolveTreeListKeyboardNavigation({
      rows,
      focusedRowId: currentRowId,
      activeNodeId,
      expandedNodeIds,
      key: event.key,
      dir,
    });
    if (!navigation) {
      findByTyping(event, currentRowId);
      return;
    }

    event.preventDefault();
    if (navigation.type === "toggle-node") {
      onToggleNode?.(navigation.nodeId);
      return;
    }
    if (navigation.type === "toggle-section") {
      onToggleSection?.(navigation.sectionId);
      return;
    }

    focusRow(navigation.rowId);
  };

  return {
    focusRowId,
    rootRef,
    handleKeyDown,
    handleKeyDownCapture,
    onRowFocus: (rowId: string) => {
      focusedElement.current = rootRef.current?.ownerDocument.activeElement as HTMLElement | null;
      setFocusedRowId(rowId);
    },
  };
};
