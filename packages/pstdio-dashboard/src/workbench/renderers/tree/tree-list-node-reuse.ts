import type { TreeListNode } from "@pstdio/ui";
import type { ResourceRef, TreeNode, WorkbenchCore } from "../../model";
import type { TreeActionParamsRequest } from "./tree-actions";

interface TreeRowContext {
  workbench: WorkbenchCore;
  sectionId?: string;
  isSidenav?: boolean;
  shortcutHints?: boolean;
  onCommandError?: (error: unknown) => void;
  onRequestParams?: (request: TreeActionParamsRequest) => void;
}

interface AdaptedTreeRow {
  workbench: WorkbenchCore;
  contextValues: Record<string, unknown>;
  resource: ResourceRef | undefined;
  isSidenav: boolean | undefined;
  shortcutHints: boolean | undefined;
  callbacks: { current: TreeRowContext };
  row: TreeListNode;
}

// A tree adapts all its rows whenever its data changes, such as one session's status in the session list. A source
// node kept from the previous read keeps its row, so the list skips rendering it. Its actions call the callbacks of
// the latest render. Row actions read context keys when they are built, so a changed key builds rows again.
const adaptedRows = new WeakMap<TreeNode, AdaptedTreeRow>();

const sameContextValues = (previous: Record<string, unknown>, next: Record<string, unknown>) => {
  if (previous === next) return true;
  const keys = Object.keys(next);
  return keys.length === Object.keys(previous).length && keys.every((key) => Object.is(previous[key], next[key]));
};

const reusable = (
  previous: AdaptedTreeRow,
  context: TreeRowContext,
  resource: ResourceRef | undefined,
  children: TreeListNode[],
) =>
  previous.workbench === context.workbench &&
  previous.resource === resource &&
  previous.callbacks.current.sectionId === context.sectionId &&
  previous.isSidenav === context.isSidenav &&
  previous.shortcutHints === context.shortcutHints &&
  Boolean(previous.callbacks.current.onCommandError) === Boolean(context.onCommandError) &&
  Boolean(previous.callbacks.current.onRequestParams) === Boolean(context.onRequestParams) &&
  previous.row.children?.length === children.length &&
  children.every((child, index) => child === previous.row.children?.[index]) &&
  sameContextValues(previous.contextValues, context.workbench.context.store.getState().values);

/** The row adapted from this node, when nothing it was built from has changed since. */
export const reuseTreeListRow = (
  node: TreeNode,
  context: TreeRowContext,
  resource: ResourceRef | undefined,
  children: TreeListNode[],
) => {
  const previous = adaptedRows.get(node);
  if (!previous || !reusable(previous, context, resource, children)) return undefined;
  previous.callbacks.current = context;
  return previous.row;
};

/** Callbacks for a new row that always call the latest render's callbacks, and records the row for reuse. */
export const trackTreeListRow = (node: TreeNode, context: TreeRowContext, resource: ResourceRef | undefined) => {
  const callbacks = { current: context };
  return {
    onCommandError: context.onCommandError && ((error: unknown) => callbacks.current.onCommandError?.(error)),
    onRequestParams:
      context.onRequestParams && ((request: TreeActionParamsRequest) => callbacks.current.onRequestParams?.(request)),
    remember: (row: TreeListNode) => {
      adaptedRows.set(node, {
        workbench: context.workbench,
        contextValues: context.workbench.context.store.getState().values,
        resource,
        isSidenav: context.isSidenav,
        shortcutHints: context.shortcutHints,
        callbacks,
        row,
      });
      return row;
    },
  };
};
