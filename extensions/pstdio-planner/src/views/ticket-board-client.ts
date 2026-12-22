import type { BoardView, BoardViews } from "@pstdio/sdk/extensions";
import type { KanbanRendererViewsSource } from "@pstdio/ui/kanban-renderer";
import type { archiveTicketColumnActionCommand } from "../commands/archive-ticket";
import type { attachTicketFileCommand } from "../commands/attach-ticket-file";
import type { createTicketCommand } from "../commands/create-ticket";
import type { ticketParents } from "../commands/parent-lane";
import type { ticketFieldsCommand, ticketMoveCommand } from "../commands/ticket-collection";
import type { editTicketView, savedTickets, ticketDetailsCommand } from "../commands/ticket-views";
import type { ReviewViewProps } from "./review-view";

export interface BoardCommands {
  "tickets.views": typeof savedTickets;
  "tickets.views.edit": typeof editTicketView;
  "tickets.move": typeof ticketMoveCommand;
  "tickets.fields": typeof ticketFieldsCommand;
  "tickets.details": typeof ticketDetailsCommand;
  "attach-file": typeof attachTicketFileCommand;
  "create-ticket": typeof createTicketCommand;
  "ticket-column-action": typeof archiveTicketColumnActionCommand;
  "tickets.parents": typeof ticketParents;
}
const boardView = (view: BoardView) => {
  if (!("viewMode" in view.settings)) throw Error("Invalid ticket display settings");
  return { ...view, settings: view.settings };
};
type Write = <T>(key: string, action: () => Promise<T>) => Promise<T>;
export const ticketViewsSource = (
  client: ReviewViewProps["client"],
  data: BoardViews,
  write: Write,
): KanbanRendererViewsSource => {
  const update = client.commands["tickets.views.edit"];
  const edit = (change: Parameters<typeof update>[0]["edit"]) => write("views", () => update({ edit: change }));
  return {
    views: data.views.map(boardView),
    defaultViewId: data.defaultViewId,
    async onCreateView(input) {
      const created = await edit({ action: "create", input });
      if (!created) throw Error("Unable to create view");
      return boardView(created);
    },
    async onUpdateView(id, input) {
      await edit({ action: "update", id, input });
    },
    async onDeleteView(id) {
      await edit({ action: "delete", id });
    },
    async onSetDefaultView(id) {
      await edit({ action: "default", id });
    },
    async onReorderViews(ids) {
      await edit({ action: "reorder", ids });
    },
  };
};
