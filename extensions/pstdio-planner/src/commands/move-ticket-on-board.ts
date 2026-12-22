import type { KanbanRendererMove } from "@pstdio/sdk/extensions";
import { moveTicket } from "../data/move-ticket";

export const moveTicketOnBoard = (ctx: Parameters<typeof moveTicket>[0], input: KanbanRendererMove) =>
  moveTicket(ctx, {
    ticketId: input.rowId,
    changes: input.attributes,
    ...(input.order ? { order: { beforeTicketId: input.order.beforeRowId } } : {}),
  });
