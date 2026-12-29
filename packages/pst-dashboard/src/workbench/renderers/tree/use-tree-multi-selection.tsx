import type { TreeList, TreeListActionMenuItem, TreeListNode, TreeListSection } from "@pstdio/ui";
import { type ComponentProps, useState } from "react";
import { workbenchText } from "@/workbench/model/shared/localization";
import type { ResourceRef, TreeNode, TreeViewSection, WorkbenchCore } from "../../model";
import { matchesContextExpression } from "../../model";
import { reportUserActionError } from "../../model/shared/run-user-action";
import { WorkbenchIcon } from "../../shell/shared/icon";

type MoveNode = NonNullable<ComponentProps<typeof TreeList>["onMoveNode"]>;
/** Resolves to whether the move was saved. */
type PersistMove = (...args: Parameters<MoveNode>) => Promise<boolean> | undefined;

interface TreeRows {
  sections: TreeViewSection[];
  childrenByNodeId: Record<string, TreeNode[]>;
  expandedNodeIds: string[];
}

const childrenOf = (node: TreeNode, rows: Pick<TreeRows, "childrenByNodeId">) => [
  ...(node.children ?? []),
  ...(rows.childrenByNodeId[node.id] ?? []),
];

const contains = (node: TreeNode, ids: string[], rows: TreeRows): boolean =>
  ids.includes(node.id) || childrenOf(node, rows).some((child) => contains(child, ids, rows));

/** Resolve a selection against the rows on screen, so an action never reaches a row that cannot be seen. */
export const resolveTreeMultiSelection = (rows: TreeRows, ids: string[]) => {
  const wanted = new Set(ids);
  const selected: string[] = [];
  /** Selected rows without a selected ancestor. Deleting or moving a folder already covers its contents. */
  const roots: TreeNode[] = [];
  /** Selected rows and everything on screen beneath them, which cannot receive the selection. */
  const covered = new Set<string>();
  let selectable = false;
  const visit = (node: TreeNode, inside: boolean) => {
    const movable = node.rowVariant === "file" && node.canDrag === true && !node.disabled;
    selectable ||= movable;
    const chosen = movable && wanted.has(node.id);
    if (chosen) selected.push(node.id);
    if (chosen && !inside) roots.push(node);
    if (chosen || inside) covered.add(node.id);
    if (!rows.expandedNodeIds.includes(node.id)) return;
    for (const child of childrenOf(node, rows)) visit(child, inside || chosen);
  };
  for (const section of rows.sections) for (const node of section.nodes) visit(node, false);
  return { selected, roots, covered, selectable };
};

const deleteActionOf = (node: TreeNode, values: Parameters<typeof matchesContextExpression>[0]) =>
  [...(node.actions ?? []), ...(node.contextMenuActions ?? [])].find(
    (action) => action.batchDelete && !action.disabled && matchesContextExpression(values, action.when),
  );

const withSelectionMenu = (nodes: TreeListNode[], ids: Set<string>, menu: TreeListActionMenuItem[]): TreeListNode[] => {
  const next = nodes.map((node) => {
    const current = node.children as TreeListNode[] | undefined;
    const children = current && withSelectionMenu(current, ids, menu);
    if (!ids.has(node.id)) return children === current ? node : { ...node, children };
    return { ...node, children, contextMenuItems: menu };
  });
  return next.some((node, index) => node !== nodes[index]) ? next : nodes;
};

/** Host-owned selection of several file rows, for deleting and moving them together. */
export const useTreeMultiSelection = (input: {
  workbench: WorkbenchCore;
  scope: string;
  rows: TreeRows;
  sections: TreeListSection[];
  activeNodeId: string | string[] | undefined;
  resource?: ResourceRef;
  moveNode?: PersistMove;
  onError?: (error: unknown) => void;
}) => {
  const { workbench, scope, rows, sections, activeNodeId, resource, moveNode, onError } = input;
  const [selection, setSelection] = useState<{ scope: string; ids: string[] }>({ scope, ids: [] });
  const ids = selection.scope === scope ? selection.ids : [];
  const { selected, roots, covered, selectable } = resolveTreeMultiSelection(rows, ids);
  if (!moveNode || !selectable) return { sections, activeNodeId, onMoveNode: moveNode };

  const onSelectionChange = (next: string[]) =>
    setSelection((current) =>
      current.scope === scope && !current.ids.length && !next.length ? current : { scope, ids: next },
    );
  if (selected.length === 0) return { sections, activeNodeId, onMoveNode: moveNode, onSelectionChange };

  const onMoveNode: MoveNode = (sourceId, targetId, position) => {
    if (!selected.includes(sourceId)) return void moveNode(sourceId, targetId, position);
    if (targetId && covered.has(targetId)) return;
    // One at a time: moves into one folder share it as a subject, so a failure would strand every queued move.
    void (async () => {
      for (const root of roots) if (!(await moveNode(root.id, targetId, position))) return;
    })();
  };

  // One selected row keeps its full menu, such as Rename and Copy path.
  if (selected.length === 1) return { sections, activeNodeId: selected, onMoveNode, onSelectionChange };

  // Deleting the open document navigates away from it. Doing that last keeps later deletes from reopening it.
  const active = [activeNodeId ?? []].flat();
  const ordered = [
    ...roots.filter((node) => !contains(node, active, rows)),
    ...roots.filter((node) => contains(node, active, rows)),
  ];
  const values = workbench.context.snapshot();
  const actions = ordered.map((node) => deleteActionOf(node, values));
  const [first] = actions;
  const label = roots.length > 1 ? workbenchText("deleteItems", { count: roots.length }) : first?.label;
  const menu: TreeListActionMenuItem[] =
    first && label && actions.every((action) => action?.batchDelete?.commandId === first.batchDelete?.commandId)
      ? [
          {
            id: "tree-delete-selection",
            label,
            icon: first.icon ? <WorkbenchIcon name={first.icon} /> : undefined,
            onAction: () => {
              const run =
                actions.length > 1
                  ? first.batchDelete?.run(
                      actions.map((action) => action?.args),
                      { resource },
                    )
                  : first.run?.(first.args, { resource });
              void Promise.resolve(run).catch(
                onError ?? ((error: unknown) => reportUserActionError(workbench, label, error)),
              );
            },
          },
        ]
      : [];
  const selectedIds = new Set(selected);
  return {
    sections: menu.length
      ? sections.map((section) => ({ ...section, nodes: withSelectionMenu(section.nodes, selectedIds, menu) }))
      : sections,
    activeNodeId: selected,
    onMoveNode,
    onSelectionChange,
  };
};
