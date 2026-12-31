import { isLocalizedString } from "@pstdio/sdk/extensions";
import { type AttributeDescriptor, KanbanRenderer } from "@pstdio/ui/kanban-renderer";
import { buildTicketAttributes } from "./data/mappers";

const attributes = JSON.parse(JSON.stringify(buildTicketAttributes([])), (_key, value) =>
  isLocalizedString(value) ? value.default : value,
) as AttributeDescriptor[];
export const ArchiveFilter = ({ state }: { state: "active" | "archived" }) => (
  <KanbanRenderer
    storageKey={`preview-ticket-archive-${state}`}
    attributes={attributes}
    rows={[
      { id: "active", title: "Active ticket", attributes: { archived: "active" } },
      { id: "archived", title: "Archived ticket", attributes: { archived: "archived" } },
    ]}
    defaultSettings={{ viewMode: "list", columnGrouping: "none" }}
  />
);
