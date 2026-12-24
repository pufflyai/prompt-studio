/** Slot names are the complete vocabulary shared by extension JSX and live workbench components. */
export const viewParts = {
  kanban: ["toolbar", "content", "dialog"],
  card: ["heading", "title", "properties"],
  resourceList: ["toolbar", "content", "dialog"],
  dataTable: ["toolbar", "content", "pagination"],
  tree: ["header", "navigation", "search", "notice", "nodes", "footer", "dialogs"],
  controls: ["notice", "actions", "fields", "footer"],
  file: ["header", "editor"],
  chat: ["transcript", "composer"],
  terminal: ["unavailable", "session"],
  actionBar: ["actions", "notice"],
} as const;

export type NativeViewKind = Exclude<keyof typeof viewParts, "card">;
export type ViewNode = string | { direction: "row" | "column"; children: ViewNode[] };
export interface ViewPresentation {
  kind: NativeViewKind;
  layout: ViewNode[];
  card?: ViewNode[];
}

// Metadata can come from an extension that does not use the SDK. Bound the complete
// tree, exclude arbitrary props and keep each stateful part mounted exactly once.
const isLayout = (input: unknown, names: readonly string[]) => {
  const remaining = new Set(names);
  let budget = 32;
  const visit = (nodes: unknown, depth: number): boolean => {
    if (!Array.isArray(nodes) || !nodes.length || nodes.length > budget || depth > 5) return false;
    budget -= nodes.length;
    for (const node of nodes) {
      if (typeof node === "string") {
        if (!remaining.delete(node)) return false;
      } else if (
        !node ||
        typeof node !== "object" ||
        Object.keys(node).length !== 2 ||
        !Object.hasOwn(node, "direction") ||
        !Object.hasOwn(node, "children") ||
        (node.direction !== "row" && node.direction !== "column") ||
        !visit(node.children, depth + 1)
      )
        return false;
    }
    return true;
  };
  return visit(input, 0) && !remaining.size;
};

export const actionParts = ["icon", "label"] as const;
export const isActionLayout = (value: unknown): value is ViewNode[] => isLayout(value, actionParts);

export const isViewPresentation = (input: unknown): input is ViewPresentation => {
  if (!input || typeof input !== "object" || !Object.hasOwn(input, "kind") || !Object.hasOwn(input, "layout"))
    return false;
  const { kind, layout, card } = input as Omit<ViewPresentation, "kind"> & { kind: keyof typeof viewParts };
  return (
    typeof kind === "string" &&
    kind !== "card" &&
    Object.hasOwn(viewParts, kind) &&
    Object.keys(input).every((key) => key === "kind" || key === "layout" || key === "card") &&
    isLayout(layout, viewParts[kind]) &&
    (card === undefined || (kind === "kanban" && isLayout(card, viewParts.card)))
  );
};
