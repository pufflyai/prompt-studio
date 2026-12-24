import type { ViewContribution } from "pst-api-contracts/extension-kernel";
import { Children, createElement, Fragment, isValidElement, type ReactNode } from "react";
import { renderSections } from "./dynamic-actions";
import { actionLayout, type Layout } from "./layout";

type Child = NonNullable<ViewContribution["content"]>[number];
type Props<K extends Child["kind"]> = Omit<Extract<Child, { kind: K }>, "kind">;
type ActionProps = Omit<Props<"action">, "layout"> & { children?: Layout<"action"> };
export const Action = (_props: ActionProps) => null;
type Source = NonNullable<Props<"live">["query"]>;
type LiveProps = {
  children: (...args: Parameters<Source>) => ReactNode | Promise<ReactNode>;
  refreshEvents?: Props<"live">["refreshEvents"];
};
export const Live = (_props: LiveProps) => null;
export const Panel = (_props: Props<"panel">) => null;

const element = (child: import("react").ReactElement): Child => {
  if (child.type === Live) {
    const { children, refreshEvents } = child.props as LiveProps;
    return {
      kind: "live",
      refreshEvents,
      query: async (...args) => renderSections(await children(...args)),
    };
  }
  if (child.type === Action) {
    const { children, ...props } = child.props as ActionProps;
    return { ...props, kind: "action", layout: actionLayout(children) };
  }
  if (child.type === Panel) return { ...(child.props as Props<"panel">), kind: "panel" };
  throw new Error("Unsupported view element");
};
/** Keep the body at its authored position. Only serializable children cross the process boundary. */
export function renderView<V extends ViewContribution>(view: V, render: (body: ReactNode) => ReactNode) {
  const body = createElement(Fragment);
  const content: Child[] = [];
  const visit = (nodes: ReactNode) =>
    Children.forEach(nodes, (child) => {
      if (child === null) return;
      if (child === body) {
        content.push(...(view.content ?? [{ kind: "body" as const }]));
        return;
      }
      if (!isValidElement(child)) throw new Error("Expected a view element");
      if (child.type === Fragment) return visit((child.props as { children: ReactNode }).children);
      content.push(element(child));
    });
  visit(render(body));
  if (
    content.filter((c) => c.kind === "live").length > 1 ||
    content.length > 64 ||
    content.filter((c) => c.kind === "body").length !== 1
  )
    throw new Error("Compose the view body exactly once in a bounded layout");
  return { ...view, content };
}
