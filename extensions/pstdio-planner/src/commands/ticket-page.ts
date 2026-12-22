import { defineCommand, l10n, params } from "@pstdio/sdk/extensions";
import { queryTicketRecords, type TicketPageInput } from "../data/query-ticket-page";

export const ticketPageCommand = defineCommand({
  id: "tickets.page",
  title: l10n("commands.ticketPage.title", "Query a page of tickets"),
  readOnly: true,
  cli: {
    description: l10n("commands.ticketPage.description", "Query ticket fields and counts without opening a board."),
  },
  params: {
    fields: params.list({ required: true }),
    page: params.json<TicketPageInput["page"], { required: true }>({ required: true }),
    filter: params.json<TicketPageInput["filter"]>(),
    sorts: params.json<TicketPageInput["sorts"]>(),
    groups: params.list(),
    search: params.text(),
    searchFields: params.list(),
  },
  run: (ctx, input) => queryTicketRecords(ctx, input, ctx.signal),
});
