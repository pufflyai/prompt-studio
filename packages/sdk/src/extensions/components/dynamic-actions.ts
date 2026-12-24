import type {
  PlacementTabMenuGroup,
  PlacementTabMenuRow,
  TreeAction as TreeCommand,
} from "pst-api-contracts/extension-kernel";
import { Children, Fragment, isValidElement, type ReactNode } from "react";
import { actionLayout, type Layout } from "./layout";

type RowProps<T> = Omit<T, "actionLayout"> & { children?: Layout<"action"> };
type GroupProps = Omit<PlacementTabMenuGroup, "rows"> & { children?: ReactNode };

export const ActionGroup = (_props: GroupProps) => null;
export const NavigationAction = (_props: RowProps<PlacementTabMenuRow>) => null;
export const TreeAction = (_props: RowProps<TreeCommand>) => null;

// A query may use live data to choose its elements. Only serializable bindings and
// the checked presentation leave the extension, using the existing snapshot format.
const collect = <T>(nodes: ReactNode, element: (props: T) => null): T[] => {
  const items: T[] = [];
  Children.forEach(nodes, (child) => {
    if (child === null) return;
    if (!isValidElement(child)) throw new Error("Expected an action element");
    if (child.type === Fragment) items.push(...collect((child.props as { children: ReactNode }).children, element));
    else if (child.type === element) items.push(child.props as T);
    else throw new Error("Unexpected action element");
  });
  return items;
};

const row = <T>({ children, ...props }: RowProps<T>) => ({
  ...props,
  ...(children && { actionLayout: actionLayout(children) }),
});

export const composeTabActions = (children: ReactNode): { menu: PlacementTabMenuGroup[] } => ({
  menu: collect(children, ActionGroup).map(({ children, ...group }) => ({
    ...group,
    rows: collect(children, NavigationAction).map(row<PlacementTabMenuRow>),
  })),
});
export const composeTreeActions = (children: ReactNode): { contextMenuActions: TreeCommand[] } => ({
  contextMenuActions: collect(children, TreeAction).map(row<TreeCommand>),
});

/** Collection group headers support navigation to a command, page or resource. */
export const composeGroupActions = (children: ReactNode) => ({
  contextMenuActions: collect(children, NavigationAction).map((item) => {
    const { id, label, action, icon, disabled, actionLayout } = row<PlacementTabMenuRow>(item);
    if (!action) throw new Error("Group actions require a navigation target");
    return {
      id,
      label,
      action,
      ...(icon && { icon }),
      ...(actionLayout && { actionLayout }),
      ...(disabled !== undefined && { disabled }),
    };
  }),
});
