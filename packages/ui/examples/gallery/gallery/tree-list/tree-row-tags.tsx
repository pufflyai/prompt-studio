import { Box } from "@chakra-ui/react";
import { BookOpen, FileText, Folder } from "lucide-react";
import { useState } from "react";
import { TreeList } from "@/components/tree-list/tree-list";
import type { TreeListSection } from "@/components/tree-list/tree-list.types";
import { TreeRowTags } from "@/components/tree-list/tree-row-tags";

const tagSections = (): TreeListSection[] => [
  {
    id: "rulebooks",
    label: "Rulebooks",
    nodes: [
      {
        id: "apparel",
        label: "Apparel rulebook",
        icon: <BookOpen size={14} />,
        isNavigable: true,
        endContent: (
          <TreeRowTags
            tags={[
              { id: "eu", label: "EU", color: "blue" },
              { id: "draft", label: "Draft", color: "orange", icon: "pencil" },
            ]}
            badge={{ label: "3", color: "red" }}
          />
        ),
        children: [
          {
            id: "apparel-titles",
            label: "Titles and naming conventions",
            icon: <FileText size={14} />,
            isNavigable: true,
            endContent: (
              <TreeRowTags
                tags={[
                  { id: "web", label: "Web shop", color: "green" },
                  { id: "market", label: "Marketplace", color: "purple" },
                  { id: "us", label: "US", color: "orange" },
                  { id: "required", label: "Required" },
                ]}
              />
            ),
          },
          {
            id: "apparel-images",
            label: "Images",
            icon: <FileText size={14} />,
            isNavigable: true,
            endContent: <TreeRowTags tags={[{ id: "web", label: "Web shop", color: "green" }]} />,
          },
        ],
      },
      {
        id: "electronics",
        label: "Electronics rulebook",
        icon: <Folder size={14} />,
        isNavigable: true,
        endContent: <TreeRowTags badge={{ label: "12" }} />,
      },
    ],
  },
];

/** Narrow the panel to see tags truncate; rows with more than two tags collapse the rest into "+N". */
export const TreeRowTagsExample = (props: { width: number }) => {
  const [expanded, setExpanded] = useState(["apparel"]);
  const [active, setActive] = useState<string | null>("apparel-titles");
  return (
    <Box width={`${props.width}px`} height="320px" padding="xs" background="bg.subtle" borderRightWidth="1px">
      <TreeList
        sections={tagSections()}
        expandedNodeIds={expanded}
        activeNodeId={active}
        onToggleNode={(id) =>
          setExpanded((ids) => (ids.includes(id) ? ids.filter((value) => value !== id) : [...ids, id]))
        }
        onNavigate={(event) => setActive(event.nodeId)}
      />
    </Box>
  );
};
