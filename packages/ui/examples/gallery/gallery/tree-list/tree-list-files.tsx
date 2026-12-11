import { Box } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { File, Folder } from "lucide-react";
import { TreeList } from "@/components/tree-list/tree-list";
import { createExamples } from "../../create-examples";

const meta = {
  component: TreeList,
} satisfies CanvasMeta<typeof TreeList>;
type Story = CanvasFrame<typeof meta>;
export const CompactFiles: Story = {
  id: "components-data-display-tree-list-files--compact-files",
  render: () => (
    <Box h="full" w="full">
      <TreeList
        sections={[
          {
            id: "files",
            label: "Files",
            nodes: [
              {
                id: "src",
                label: "src",
                rowVariant: "file",
                icon: <Folder />,
                children: [
                  { id: "src/index.ts", label: "index.ts", rowVariant: "file", icon: <File /> },
                  { id: "src/notes.ts", label: "notes.ts", rowVariant: "file", icon: <File /> },
                ],
              },
              { id: "README.md", label: "README.md", rowVariant: "file", icon: <File /> },
            ],
          },
        ]}
        expandedNodeIds={["src"]}
        expandedSectionIds={["files"]}
        activeNodeId="src/notes.ts"
        nodeGap="0"
      />
    </Box>
  ),
};

export const TreeListFilesExamples = createExamples(meta, { CompactFiles });
