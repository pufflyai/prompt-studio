import type { ViewContribution } from "pst-api-contracts/extension-kernel";
import { createElement, Fragment, type ReactNode } from "react";
import { forEachElement, unsupported } from "./children";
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

const expected = "Action, Panel, Live or a fragment";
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
  throw unsupported(child, expected);
};
/** Keep the body at its authored position. Only serializable children cross the process boundary. */
export function renderView<V extends ViewContribution>(view: V, render: (body: ReactNode) => ReactNode) {
  const body = createElement(Fragment);
  const content: Child[] = [];
  const visit = (nodes: ReactNode) =>
    forEachElement(nodes, expected, (child) => {
      if (child === body) {
        content.push(...(view.content ?? [{ kind: "body" as const }]));
        return;
      }
      if (child.type === Fragment) return visit((child.props as { children: ReactNode }).children);
      content.push(element(child));
    });
  visit(render(body));
  if (content.filter((c) => c.kind === "live").length > 1)
    throw new Error(`Use one Live per view. View "${view.id}" has more; put every Section in the same Live`);
  if (content.length > 64) throw new Error(`A view can hold at most 64 elements (found ${content.length})`);
  const bodies = content.filter((c) => c.kind === "body").length;
  if (bodies !== 1) throw new Error(`Include the view body exactly once (found ${bodies})`);
  return { ...view, content };
}
