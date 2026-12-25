import { Box, Flex } from "@chakra-ui/react";
import type { ViewNode, ViewPresentation, viewParts } from "@pstdio/sdk/extensions";
import { createContext, Fragment, type ReactNode, useContext } from "react";

export const ViewComposition = createContext<ViewPresentation | undefined>(undefined);

/** An element outside the view that holds its toolbar, such as a header that already names the page. */
export const ViewToolbarHost = createContext<HTMLElement | undefined>(undefined);

const BarEdge = createContext<"top" | "bottom">("bottom");
/** The border that separates a bar from the content it controls, wherever the layout puts the bar. */
export const useBarBorder = () =>
  useContext(BarEdge) === "top"
    ? ({ borderTopWidth: "1px", borderColor: "border.subtle" } as const)
    : ({ borderBottomWidth: "1px", borderColor: "border.subtle" } as const);

type PartKind = keyof typeof viewParts;
type Parts<K extends PartKind> = Record<(typeof viewParts)[K][number], ReactNode>;

const flexible = new Set(["content", "nodes", "fields", "editor", "transcript", "session", "unavailable"]);
const holds = (node: ViewNode, names: Set<string>): boolean =>
  typeof node === "string" ? names.has(node) : node.children.some((child) => holds(child, names));
// A transcript has no width of its own, so a composer beside it would otherwise take the whole row.
const halfWidth = new Set(["transcript"]);

// In a row of fixed parts, a bar takes the spare width so its actions and border reach the edge.
const bars = new Set(["toolbar", "header"]);

/** `rest` sizes the groups that hold no flexible part. */
const arrange = (
  nodes: ViewNode[],
  parts: Record<string, ReactNode>,
  rest: "none" | "0 1 auto",
  growBars = false,
  direction: "row" | "column" = "column",
): ReactNode[] => {
  const elements: ReactNode[] = [];
  const contentIndex = direction === "column" ? nodes.findIndex((node) => holds(node, flexible)) : -1;
  // Parts below the content separate themselves from it with their upper edge.
  const place = (key: string, index: number, element: ReactNode) =>
    contentIndex >= 0 && index > contentIndex ? (
      <BarEdge key={key} value="top">
        {element}
      </BarEdge>
    ) : (
      <Fragment key={key}>{element}</Fragment>
    );
  for (const [index, node] of nodes.entries()) {
    if (typeof node === "string") {
      const element = parts[node];
      if (element == null || typeof element === "boolean") continue;
      elements.push(
        growBars && bars.has(node) ? (
          <Box key={node} flex="1" minW="0">
            {element}
          </Box>
        ) : (
          place(node, index, element)
        ),
      );
      continue;
    }
    const children = arrange(
      node.children,
      parts,
      rest,
      node.direction === "row" && !holds(node, flexible),
      node.direction,
    );
    if (!children.length) continue;
    // Stateful parts can also return null or consist entirely of portals.
    elements.push(
      place(
        JSON.stringify(node),
        index,
        <Flex
          direction={node.direction}
          minH="0"
          minW={holds(node, halfWidth) ? "50%" : "0"}
          flex={holds(node, flexible) ? "1" : rest}
          // Row and Column take no spacing, so parts keep the spacing of the surface around the group.
          css={{ gap: "inherit", "&:empty": { display: "none" } }}
        >
          {children}
        </Flex>,
      ),
    );
  }
  return elements;
};

/** Layout is supplied by the owning view. Without an extension layout, preserve
 * the order of the caller's parts, including standalone UI library usage. */
export const ViewLayout = <K extends PartKind>({ name, parts }: { name: K; parts: Parts<NoInfer<K>> }) => {
  const view = useContext(ViewComposition);
  const layout = view?.kind === name ? view.layout : undefined;
  const nodes = name === "card" ? view?.card : layout;
  const elements: Record<string, ReactNode> = parts;
  // The composer shares a row with the transcript; toolbars and headers keep their size.
  return <>{arrange(nodes ?? Object.keys(elements), elements, name === "chat" ? "0 1 auto" : "none")}</>;
};

interface ActionLayoutProps {
  layout?: ViewNode[];
  icon: ReactNode;
  label: ReactNode;
}

/** Keep selection, focus, shortcuts and confirmation in the accessible host control. */
export const ActionLayout = ({ layout, icon, label }: ActionLayoutProps) =>
  layout ? (
    arrange(layout, { icon, label }, "0 1 auto")
  ) : (
    <>
      {icon}
      {label}
    </>
  );
