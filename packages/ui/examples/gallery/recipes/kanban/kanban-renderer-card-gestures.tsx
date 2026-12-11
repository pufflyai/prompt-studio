import { Button } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { KanbanRendererCard } from "@/components/kanban-renderer/kanban-renderer-card";
import { SessionIndicator } from "@/components/primitives/session-indicator";
import { createExamples } from "../../create-examples";

const meta: CanvasMeta<typeof KanbanRendererCard> = {
  component: KanbanRendererCard,
};
const openCard = () => {};
const openSession = () => {};
export const NestedControlRelease: CanvasFrame<typeof KanbanRendererCard> = {
  id: "patterns-kanban-renderer-card-gestures--nested-control-release",
  args: {
    title: "Keep the ticket board open",
    onClick: openCard,
    customSlots: [
      <Button
        key="session"
        aria-label="Open latest session"
        variant="ghost"
        size="xs"
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.stopPropagation();
          openSession();
        }}
      >
        <SessionIndicator status="failed" ariaLabel="Latest session status" />
      </Button>,
    ],
  },
};

export const KanbanRendererCardGesturesExamples = createExamples(meta, { NestedControlRelease });
