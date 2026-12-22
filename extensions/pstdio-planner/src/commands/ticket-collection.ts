import { type CollectionField, defineCollection, defineCommand, l10n, params } from "@pstdio/sdk/extensions";
import { moveTicket, type TicketMove } from "../data/move-ticket";
import { ticketTagAttributeId } from "../data/ticket-tags";
import { prepareTicketViewQuery } from "../data/ticket-view-selection";
import { plannerSchemaChanged, plannerTicketsChanged } from "../events";
import { milestonesChanged } from "../milestones/contracts";
import { ticketPageCommand } from "./ticket-page";

export const ticketFieldsCommand = defineCommand({
  id: "tickets.fields",
  title: l10n("commands.ticketFields.title", "List ticket fields"),
  readOnly: true,
  cli: { description: "List ticket fields and supported operations." },
  async run(ctx) {
    const { fields: query, tags } = await prepareTicketViewQuery(ctx, {});
    const fields: CollectionField[] = Object.entries(query).map(([id, field]) => ({
      id,
      kind: field.kind,
      label: tags.find((tag) => ticketTagAttributeId(tag) === id)?.name ?? id,
      filterable: field.filterable !== false,
      sortable: field.kind !== "enum-multi" && field.sortable !== false,
      groupable:
        field.kind === "enum" && !["archived", "milestoneState", "needsAttention", "reviewRequests"].includes(id),
      displayable: !["title", "parentId", "archived", "reviewRequests", "shorthand"].includes(id),
      ...(field.options ? { options: field.options } : {}),
    }));
    // Existing saved settings refer to the related resources field.
    fields.push({
      id: "workspace",
      label: "Linked resources",
      kind: "string",
      filterable: false,
      sortable: false,
      displayable: true,
    });
    return { fields };
  },
});
export const ticketMoveCommand = defineCommand({
  id: "tickets.move",
  title: l10n("commands.ticketMove.title", "Move a ticket"),
  mutating: true,
  cli: { description: "Change ticket status, tags, milestone or order." },
  params: {
    ticketId: params.text({ required: true }),
    changes: params.json<TicketMove["changes"], { required: true }>({ required: true }),
    order: params.json<TicketMove["order"]>(),
  },
  run: moveTicket,
});
export const ticketCollection = defineCollection({
  id: "tickets",
  title: l10n("kanbanRenderers.tickets.title", "Tickets"),
  fields: ticketFieldsCommand.ref,
  query: ticketPageCommand.ref,
  defaultQuery: {
    filter: { conjunction: "and", rules: [{ attributeId: "archived", condition: "is-any-of", value: ["active"] }] },
    sorts: [{ attributeId: "created", direction: "desc" }],
  },
  refreshEvents: [plannerTicketsChanged, plannerSchemaChanged, milestonesChanged],
});
