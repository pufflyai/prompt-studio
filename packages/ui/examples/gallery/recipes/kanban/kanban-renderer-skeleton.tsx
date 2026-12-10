import { Box } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { KanbanRendererSkeleton } from "@/components/kanban-renderer/kanban-renderer-skeleton";
import { createExamples } from "../../create-examples";

const meta: CanvasMeta<typeof KanbanRendererSkeleton> = {
  component: KanbanRendererSkeleton,
  fullscreen: true,
  args: { viewMode: "board" },
  decorators: [
    (Story) => (
      <Box height="var(--gallery-viewport, 100vh)">
        <Story />
      </Box>
    ),
  ],
};
type Story = CanvasFrame<typeof KanbanRendererSkeleton>;
export const Board: Story = {
  id: "patterns-kanban-renderer-loading--board",
};
export const List: Story = {
  id: "patterns-kanban-renderer-loading--list",
  args: { viewMode: "list" },
};

export const KanbanRendererSkeletonExamples = createExamples(meta, { Board, List });
