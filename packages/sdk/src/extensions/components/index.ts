import {
  isViewPresentation,
  type NativeViewKind,
  type ViewBody,
  type ViewContribution,
  type ViewNode,
  type ViewPresentation,
  viewParts,
} from "pst-api-contracts/extension-kernel";
import { Children, createElement, Fragment, isValidElement, type ReactElement, type ReactNode } from "react";
import { createView } from "../define-contribution";

type GroupProps = { children: ReactNode };
export const Row = ({ children }: GroupProps) =>
  createElement("div", { style: { display: "flex", flexDirection: "row" } }, children);
export const Column = ({ children }: GroupProps) =>
  createElement("div", { style: { display: "flex", flexDirection: "column" } }, children);

type PartKind = keyof typeof viewParts;
type Layout<K extends PartKind> = (parts: Record<(typeof viewParts)[K][number], ReactElement>) => ReactNode;

// Opaque elements prevent a template from supplying its own props, callbacks or
// keys to a privileged host component. Only structure crosses the process boundary.
const compose = <K extends PartKind>(kind: K, layout: Layout<K>) => {
  const elements = new Map<ReactElement, string>(
    viewParts[kind].map((name) => [createElement(Fragment, { key: name }), name]),
  );
  const parts = Object.fromEntries([...elements].map(([element, name]) => [name, element])) as Parameters<Layout<K>>[0];
  return visit(layout(parts), elements);
};
const visit = (children: ReactNode, elements: Map<ReactElement, string>): ViewNode[] => {
  const result: ViewNode[] = [];
  Children.forEach(children, (child) => {
    if (child === null) return;
    if (!isValidElement<GroupProps>(child)) throw new Error("Expected a view part, fragment, Row or Column");
    const name = elements.get(child);
    if (name) result.push(name);
    else if (child.type === Fragment) result.push(...visit(child.props.children, elements));
    else if (child.type === Row || child.type === Column)
      result.push({
        direction: child.type === Row ? "row" : "column",
        children: visit(child.props.children, elements),
      });
    else throw new Error("Unsupported view component. Use an isolated React entry for custom DOM and hooks.");
  });
  return result;
};

/** Compose a pure JSX template at declaration time. Stateful slots are supplied by the workbench at mount. */
export const composeView = <K extends NativeViewKind>(
  kind: K,
  layout: Layout<K>,
  card?: K extends "kanban" ? Layout<"card"> : never,
) => {
  const presentation = { kind, layout: compose(kind, layout), ...(card && { card: compose("card", card) }) };
  if (!isViewPresentation(presentation))
    throw new Error(`Compose each ${kind} view part exactly once in a bounded layout`);
  return presentation;
};

type Source<K extends NativeViewKind> = Omit<Extract<ViewBody, { kind: K }>, "kind">;
type ComponentView<K extends NativeViewKind, S> = Omit<ViewContribution, "ref" | "body" | "presentation"> & {
  presentation: ViewPresentation & { kind: K };
  source: S & Source<K>;
};

type DeclaredView<K extends NativeViewKind, S> = Omit<ViewContribution, "body" | "presentation"> & {
  presentation: ViewPresentation & { kind: K };
  body: S & { kind: K } & (K extends "kanban" | "resourceList" | "dataTable"
      ? { queryMode?: "paged" | "static" }
      : unknown);
};

/** Keep existing references and native source callbacks for extensions using JSX. */
export function defineComponentView<K extends NativeViewKind, S extends Source<K>, Id extends string>(
  view: ComponentView<K, S> & { id: Id },
): DeclaredView<K, S> & { id: Id };
export function defineComponentView({
  source,
  presentation,
  ...view
}: Omit<ViewContribution, "ref" | "body" | "presentation"> & { presentation: ViewPresentation; source: object }) {
  if (!isViewPresentation(presentation)) throw new Error("Invalid view presentation");
  return createView({ ...view, presentation, body: { ...source, kind: presentation.kind } as ViewBody });
}
