import { KanbanRendererCreateDialog } from "@pstdio/ui/kanban-renderer";
import { useState } from "react";
import { createTicketFormConfig } from "./ticket-create-form";
export const NewTicket = () => {
  const [open, setOpen] = useState(true);
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)}>
        New ticket
      </button>
    );
  return (
    <KanbanRendererCreateDialog
      open={open}
      columnId="ready"
      columnAttributeId="status"
      attributes={[
        {
          id: "status",
          label: "Status",
          editable: true,
          type: { kind: "enum", options: [{ value: "ready", label: "Ready", icon: "circle" }] },
        },
      ]}
      config={createTicketFormConfig((_key, fallback) => fallback ?? "")}
      onClose={() => setOpen(false)}
      onSubmit={() => {}}
    />
  );
};
