import { Flex } from "@chakra-ui/react";
import type { ViewNode, ViewPresentation, viewParts } from "@pstdio/sdk/extensions";
import { createContext, Fragment, type ReactNode, useContext } from "react";

export const ViewComposition = createContext<ViewPresentation | undefined>(undefined);

type PartKind = keyof typeof viewParts;
type Parts<K extends PartKind> = Record<(typeof viewParts)[K][number], ReactNode>;

const flexible = new Set(["content", "nodes", "fields", "editor", "transcript", "session"]);
const fillsSpace = (node: ViewNode): boolean =>
  typeof node === "string" ? flexible.has(node) : node.children.some(fillsSpace);

const arrange = (nodes: ViewNode[], parts: Record<string, ReactNode>): ReactNode[] => {
  const elements: ReactNode[] = [];
  for (const node of nodes) {
    if (typeof node === "string") {
      const element = parts[node];
      if (element != null && typeof element !== "boolean") elements.push(<Fragment key={node}>{element}</Fragment>);
      continue;
    }
    const children = arrange(node.children, parts);
    if (!children.length) continue;
    // Stateful parts can also return null or consist entirely of portals.
    elements.push(
      <Flex
        key={JSON.stringify(node)}
        direction={node.direction}
        minH="0"
        minW="0"
        flex={fillsSpace(node) ? "1" : "none"}
        css={{ "&:empty": { display: "none" } }}
      >
        {children}
      </Flex>,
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
  return <>{arrange(nodes ?? Object.keys(elements), elements)}</>;
};

interface ActionLayoutProps {
  layout?: ViewNode[];
  icon: ReactNode;
  label: ReactNode;
}

/** Keep selection, focus, shortcuts and confirmation in the accessible host control. */
export const ActionLayout = ({ layout, icon, label }: ActionLayoutProps) =>
  layout ? (
    arrange(layout, { icon, label })
  ) : (
    <>
      {icon}
      {label}
    </>
  );
