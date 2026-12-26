import { actionParts, isActionLayout, type ViewNode, viewParts } from "pst-api-contracts/extension-kernel";
import { createElement, Fragment, type ReactElement, type ReactNode } from "react";
import { forEachElement, unsupported } from "./children";

type GroupProps = { children: ReactNode };
export const Row = ({ children }: GroupProps) =>
  createElement("div", { style: { display: "flex", flexDirection: "row" } }, children);
export const Column = ({ children }: GroupProps) =>
  createElement("div", { style: { display: "flex", flexDirection: "column" } }, children);

const names = { ...viewParts, action: actionParts };
type PartKind = keyof typeof names;
export type Layout<K extends PartKind> = (elements: Record<(typeof names)[K][number], ReactElement>) => ReactNode;

// Opaque elements prevent a template from supplying its own props, callbacks or
// keys to a privileged host component. Only structure crosses the process boundary.
export const compose = <K extends PartKind>(kind: K, layout: Layout<K>) => {
  const elements = new Map<ReactElement, string>(
    names[kind].map((name) => [createElement(Fragment, { key: name }), name]),
  );
  const parts = Object.fromEntries([...elements].map(([element, name]) => [name, element])) as Parameters<Layout<K>>[0];
  return visit(layout(parts), elements);
};
const expected = "a view part, fragment, Row or Column";
const visit = (children: ReactNode, elements: Map<ReactElement, string>): ViewNode[] => {
  const result: ViewNode[] = [];
  forEachElement(children, expected, (child) => {
    const props = child.props as GroupProps;
    const name = elements.get(child);
    if (name) result.push(name);
    else if (child.type === Fragment) result.push(...visit(props.children, elements));
    else if (child.type === Row || child.type === Column)
      result.push({
        direction: child.type === Row ? "row" : "column",
        children: visit(props.children, elements),
      });
    else throw unsupported(child, expected);
  });
  return result;
};

export const actionLayout = (layout?: Layout<"action">) => {
  const parts = layout ? compose("action", layout) : ["icon", "label"];
  if (!isActionLayout(parts)) throw new Error("Compose the action icon and label exactly once");
  return parts;
};
