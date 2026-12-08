import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { BackgroundMenu } from "./background-menu";

export default { title: "Extensions/Planner/Timeline/Create menu" } satisfies CanvasMeta;
export const TicketAndGate = {
  id: "extensions-planner-timeline-create-menu--ticket-and-gate",
  args: { x: 160, y: 160 },
  controls: {
    x: { type: "number", min: 0, max: 480, step: 10, label: "Horizontal anchor" },
    y: { type: "number", min: 0, max: 320, step: 10, label: "Vertical anchor" },
  },
  render: ({ x, y }) => <BackgroundMenu key={`${x}:${y}`} context={{ x, y }} onCreate={() => {}} onClose={() => {}} />,
} satisfies CanvasFrame<{ x: number; y: number }>;
