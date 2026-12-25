import type {
  PlacementTabMenuGroup,
  PlacementTabMenuRow,
  TreeAction as TreeCommand,
} from "pst-api-contracts/extension-kernel";
import { Fragment, type ReactNode } from "react";
import { forEachElement, unsupported } from "./children";
import { actionLayout, type Layout } from "./layout";

type RowProps<T> = Omit<T, "actionLayout"> & { children?: Layout<"action"> };
type GroupProps = Omit<PlacementTabMenuGroup, "rows"> & { children?: ReactNode };

export const Section = (_props: GroupProps) => null;
export const NavigationAction = (_props: RowProps<PlacementTabMenuRow>) => null;
export const TreeAction = (_props: RowProps<TreeCommand>) => null;

// A query may use live data to choose its elements. Only serializable bindings and
// the checked presentation leave the extension, using the existing snapshot format.
const collect = <T>(nodes: ReactNode, element: (props: T) => null): T[] => {
  const items: T[] = [];
  forEachElement(nodes, element.name, (child) => {
    if (child.type === Fragment) items.push(...collect((child.props as { children: ReactNode }).children, element));
    else if (child.type === element) items.push(child.props as T);
    else throw unsupported(child, element.name);
  });
  return items;
};

const row = <T>({ children, ...props }: RowProps<T>) => ({
  ...props,
  ...(children && { actionLayout: actionLayout(children) }),
});

export const renderSections = (children: ReactNode) => ({
  content: collect(children, Section).map(({ children, ...group }) => ({
    ...group,
    rows: collect(children, NavigationAction).map(row<PlacementTabMenuRow>),
  })),
});
export const renderTreeRow = (children: ReactNode): { contextMenuActions: TreeCommand[] } => ({
  contextMenuActions: collect(children, TreeAction).map(row<TreeCommand>),
});

/** Collection group headers support navigation to a command, page or resource. */
export const renderGroup = (children: ReactNode) => ({
  contextMenuActions: collect(children, NavigationAction).map((item) => {
    const { id, label, action, icon, iconColor, selected, disabled, actionLayout } = row<PlacementTabMenuRow>(item);
    if (!action) throw new Error("Group actions require a navigation target");
    if (iconColor || selected) throw new Error(`Group action "${id}" does not support iconColor or selected`);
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
