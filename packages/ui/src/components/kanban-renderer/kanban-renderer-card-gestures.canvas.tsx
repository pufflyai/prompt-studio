import { Button } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { SessionIndicator } from "../primitives/session-indicator";
import { KanbanRendererCard } from "./kanban-renderer-card";

const meta: CanvasMeta<typeof KanbanRendererCard> = {
  title: "UI V1/Design system/Patterns/Kanban renderer/Card gestures",
  component: KanbanRendererCard,
};
export default meta;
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
