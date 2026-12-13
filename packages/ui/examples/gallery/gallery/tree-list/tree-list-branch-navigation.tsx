import { Stack, Text } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { useState } from "react";
import { TreeList } from "@/components/tree-list/tree-list";
import { createExamples } from "../../create-examples";

const NavigableBranch = () => {
  const [expanded, setExpanded] = useState<string[]>([]);
  const [opened, setOpened] = useState("Nothing open");
  return (
    <Stack maxW="60">
      <TreeList
        sections={[
          {
            id: "project",
            nodes: [
              {
                id: "notes",
                label: "Notes",
                isContainer: true,
                navigationIntent: { id: "page", payload: "notes" },
                children: [{ id: "note", label: "First note", navigationIntent: { id: "resource", payload: "note" } }],
              },
              { id: "long-label", label: "A navigation title that is too long to fit in the sidebar" },
              {
                id: "long-menu-label",
                label: "A navigation menu title that is too long to fit in the sidebar",
                menuItems: [{ id: "details", label: "View details", onAction: () => setOpened("Details") }],
              },
            ],
          },
        ]}
        expandedNodeIds={expanded}
        onToggleNode={(id) =>
          setExpanded((ids) => (ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id]))
        }
        onNavigate={({ node }) => setOpened(String(node.label))}
      />
      <Text role="status">{opened}</Text>
    </Stack>
  );
};
const meta = {
  component: NavigableBranch,
} satisfies CanvasMeta<typeof NavigableBranch>;
export const PageAndChildren: CanvasFrame<typeof meta> = {
  id: "components-data-display-tree-list-branch-navigation--page-and-children",
};

export const TreeListBranchNavigationExamples = createExamples(meta, { PageAndChildren });
