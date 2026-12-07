import type { DragEvent as ReactDragEvent, ReactNode } from "react";
import { readDraggedTreeNodeId } from "./tree-list-drag";

interface TreeListMoveSurfaceProps {
  children: ReactNode;
  onMoveNode?: (sourceNodeId: string, targetNodeId?: string, position?: "before" | "after" | "inside") => void;
}

export const TreeListMoveSurface = (props: TreeListMoveSurfaceProps) => {
  const { children, onMoveNode } = props;

  const handleDragOver = (event: ReactDragEvent<HTMLElement>) => {
    if (!onMoveNode) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
  };

  const handleDrop = (event: ReactDragEvent<HTMLElement>) => {
    if (!onMoveNode) return;
    event.preventDefault();
    const sourceNodeId = readDraggedTreeNodeId(event.dataTransfer);
    if (sourceNodeId) onMoveNode(sourceNodeId, undefined, "inside");
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: The tree supplies a separate keyboard path for moving rows.
    <div
      style={{
        boxSizing: "border-box",
        padding: "var(--pstdio-space-xs)",
        width: "100%",
        minWidth: 0,
        maxWidth: "100%",
        minHeight: "100%",
        flex: "1 0 auto",
      }}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      {children}
    </div>
  );
};
