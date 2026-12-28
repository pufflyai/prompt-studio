import {
  isViewPresentation,
  type NativeViewKind,
  type ViewNode,
  type ViewPresentation,
  viewParts,
} from "pst-api-contracts/extension-kernel";
import type { ReactNode } from "react";
import { readElements, type ViewElement } from "./components/children";
import { type ContentName, contentKinds } from "./components/elements";

interface ComposedParts {
  presentation?: ViewPresentation;
  /** The controls that replace the normal toolbar, and the side of the content they are on. */
  toolbar?: { controls: ViewElement[]; edge: "above" | "below" };
}

const collections: ContentName[] = ["Kanban", "List", "Table"];
const holds = (node: ViewNode, part: string): boolean =>
  typeof node === "string" ? node === part : node.children.some((child) => holds(child, part));

const missing = (names: string[], place: string) => {
  if (names.length)
    throw new Error(`Add ${names.map((name) => `<${name} />`).join(", ")} to ${place}, or leave out its parts`);
};

/** Read the order of a component's parts. Every part has to be there once, because the host keeps each one mounted. */
const readLayout = (nodes: ReactNode, parts: Map<string, string>, place: string) => {
  const found = new Map<string, ViewElement>();
  const visit = (children: ReactNode): ViewNode[] =>
    readElements(children, [...parts.keys(), "Row", "Column"], place).map((element) => {
      const { name, props } = element;
      if (name === "Row" || name === "Column")
        return { direction: name === "Row" ? "row" : "column", children: visit(props.children as ReactNode) };
      if (found.has(name)) throw new Error(`Use one ${name} in ${place}`);
      found.set(name, element);
      return parts.get(name)!;
    });
  const layout = visit(nodes);
  if (found.size)
    missing(
      [...parts.keys()].filter((name) => !found.has(name)),
      place,
    );
  return { layout, found };
};

const partNames = (component: ContentName, parts: readonly string[]) =>
  new Map(parts.map((part) => [`${component}.${part[0].toUpperCase()}${part.slice(1)}`, part]));

export const composeParts = (component: ContentName, children: ReactNode, view: string): ComposedParts => {
  const place = `${component} in view "${view}"`;
  const kind: NativeViewKind = contentKinds[component];
  const { layout, found } = readLayout(children, partNames(component, viewParts[kind]), place);
  if (!layout.length) return {};

  const [card, extraCard] =
    component === "Kanban"
      ? readElements(found.get("Kanban.Content")?.props.children as ReactNode, ["Kanban.Card"], "Kanban.Content")
      : [];
  if (extraCard) throw new Error(`Use one Kanban.Card in ${place}`);
  const cardParts = readLayout(card?.props.children as ReactNode, partNames("Kanban", viewParts.card), "Kanban.Card");
  const presentation = { kind, layout, ...(cardParts.layout.length && { card: cardParts.layout }) };
  if (!isViewPresentation(presentation))
    throw new Error(`Fill each Row and Column in ${place}, and nest fewer of them`);

  if (!collections.includes(component)) return { presentation };
  const bar = [`${component}.Filters`, `${component}.Views`];
  const toolbar = `${component}.Toolbar`;
  const controls = readElements(
    found.get(toolbar)?.props.children as ReactNode,
    [...bar, "Spacer", "Action", "Live"],
    toolbar,
  );
  if (!controls.length) return { presentation };
  missing(
    bar.filter((name) => !controls.some((control) => control.name === name)),
    toolbar,
  );
  const repeated = bar.find((name) => controls.filter((control) => control.name === name).length > 1);
  if (repeated) throw new Error(`Use one ${repeated} in ${toolbar}`);
  const position = layout.indexOf("toolbar");
  if (position < 0) throw new Error(`Take ${toolbar} out of its Row or Column in ${place} before you give it controls`);
  const edge = position < layout.findIndex((node) => holds(node, "content")) ? "above" : "below";
  return { presentation, toolbar: { controls, edge } };
};
