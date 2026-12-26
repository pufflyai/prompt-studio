import { Box } from "@chakra-ui/react";
import type { DragEvent as ReactDragEvent, ReactNode } from "react";
import type { TreeListProps } from "./tree-list";
import { readDraggedTreeNodeId } from "./tree-list-drag";
import { TreeMovePreview, type useTreeMovePreview } from "./tree-list-move-preview";

interface TreeListMoveSurfaceProps {
  children: ReactNode;
  tree: TreeListProps;
  preview: ReturnType<typeof useTreeMovePreview>;
}

export const TreeListMoveSurface = (props: TreeListMoveSurfaceProps) => {
  const { children, tree } = props;
  const { onMoveNode } = tree;
  const preview = props.preview;

  const handleDragOver = (event: ReactDragEvent<HTMLElement>) => {
    if (!onMoveNode) return;
    event.preventDefault();
    preview?.hover(undefined);
    event.dataTransfer.dropEffect = "move";
  };

  const handleDrop = (event: ReactDragEvent<HTMLElement>) => {
    if (!onMoveNode) return;
    event.preventDefault();
    const sourceNodeId = readDraggedTreeNodeId(event.dataTransfer);
    if (sourceNodeId) onMoveNode(sourceNodeId, undefined, "inside");
  };

  return (
    <Box
      p="xs"
      // A pinned list covers its neighbor with this surface while it makes room for a row.
      bg="inherit"
      w="full"
      minW="0"
      maxW="full"
      minH="full"
      flex="1 0 auto"
      onDragOver={handleDragOver}
      onDropCapture={preview?.end}
      onDragEnd={preview?.end}
      onDrop={handleDrop}
    >
      <TreeMovePreview value={preview}>{children}</TreeMovePreview>
    </Box>
  );
};
