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
/** The saved views of a board, list or table. */
export const Views = () => null;
/** Search, filters and display settings of a board, list or table. */
export const Filters = () => null;
/** Push the controls after it to the end of the row. */
export const Spacer = () => null;
/** Comments and changes of the resource the view shows. Declare `activity` on that resource's kind. */
export const Activity = () => null;
/** Another view of this extension above or below the body, for the same resource. */
export const Include = (_props: Props<"include">) => null;

const expected = "Action, Panel, Live, Views, Filters, Spacer, Activity, Include or a fragment";
const barParts = new Map<unknown, Child>([
  [Views, { kind: "views" }],
  [Filters, { kind: "filters" }],
  [Spacer, { kind: "spacer" }],
  [Activity, { kind: "activity" }],
]);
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
  if (child.type === Include) return { ...(child.props as Props<"include">), kind: "include" };
  const part = barParts.get(child.type);
  if (part) return part;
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
  if (content.filter((c) => c.kind === "activity").length > 1)
    throw new Error(`Use one Activity per view (view "${view.id}" has more)`);
  if (content.length > 64) throw new Error(`A view can hold at most 64 elements (found ${content.length})`);
  const bodies = content.filter((c) => c.kind === "body").length;
  if (bodies !== 1) throw new Error(`Include the view body exactly once (found ${bodies})`);
  return { ...view, content };
}
