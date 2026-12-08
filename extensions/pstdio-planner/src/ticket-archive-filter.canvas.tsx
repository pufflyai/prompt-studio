import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { isLocalizedString } from "@pstdio/sdk/extensions";
import { type AttributeDescriptor, KanbanRenderer } from "@pstdio/ui/kanban-renderer";
import { buildTicketAttributes } from "./data/mappers";

const meta: CanvasMeta<typeof KanbanRenderer> = {
  title: "Extensions/Planner/Tickets/Archive filter",
  component: KanbanRenderer,
  fullscreen: true,
};
export default meta;
type Story = CanvasFrame<typeof meta>;
const attributes = JSON.parse(JSON.stringify(buildTicketAttributes([])), (_key, value) =>
  isLocalizedString(value) ? value.default : value,
) as AttributeDescriptor[];
export const Active: Story = {
  id: "extensions-planner-ticket-archive-filter--active",
  description: "Use the Ticket filter to switch between the active and archived tickets.",
  args: {
    storageKey: "preview-ticket-archive-active",
    attributes,
    rows: [
      { id: "active", title: "Active ticket", attributes: { archived: "active" } },
      { id: "archived", title: "Archived ticket", attributes: { archived: "archived" } },
    ],
    defaultSettings: { viewMode: "list", columnGrouping: "none" },
  },
};
