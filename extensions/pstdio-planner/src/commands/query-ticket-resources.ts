import type { CommandPaletteResourceContribution, StoragePredicate } from "@pstdio/sdk/extensions";
import { TICKET_RESOURCE_ICON } from "../data/mappers";
import { ensureTicketStorage } from "../data/read-migrated-tickets";
import { boardTicketIndex } from "../data/storage-indexes";
import { ticketPageTarget } from "../data/ticket-page-target";
import { ticketQuerySummary } from "../data/ticket-query-summary";
import {
  plannerOwnerFor,
  readTicketParentLookup,
  ticketDisplayTitle,
  ticketResourceReference,
} from "../data/ticket-resource-hierarchy";
import type { TicketSummary } from "../data/ticket-summary";
import { activeTicket } from "../data/ticket-view-state";

const contains = (field: string, value: string) => ({ field, op: "textContains" as const, value });

const activeMatches = (predicate?: StoragePredicate): StoragePredicate =>
  predicate ? { all: [activeTicket, predicate] } : activeTicket;

type QueryArgs = Parameters<CommandPaletteResourceContribution["query"]>;

export const queryTicketResources = async (ctx: QueryArgs[0], input: QueryArgs[1] & { cursor?: string }) => {
  const query = (input.query ?? "").trim().toLowerCase();
  const limit = Math.min(input.limit ?? 100, 100);
  await ensureTicketStorage(ctx);
  const index = await boardTicketIndex(ctx.storage);
  const matches = query ? await ctx.resources.findByShorthand({ kind: "ticket", shorthand: query.toUpperCase() }) : [];
  const matchedIds = matches.map(({ id }) => id);
  const [prefix, suffix] = query.split(/ (.*)/s);
  const any: StoragePredicate[] = [contains("title", query), contains("shorthand", query)];
  if (suffix !== undefined) any.push({ all: [contains("shorthand", prefix), contains("title", suffix)] });

  // Search the same active index as the board, without computing card badges and linked resources per keystroke.
  const selected = new Map<string, TicketSummary>();
  const collect = async (predicate: StoragePredicate | undefined, exact: boolean, start?: string) => {
    let cursor = start,
      revision: string | undefined;
    while (selected.size < limit) {
      const page = await ctx.storage.records.query({
        index,
        fields: ["id", "shorthand", "title", "parentId"],
        limit: limit - selected.size,
        cursor,
        revision,
        where: activeMatches(predicate),
        orderBy: [{ field: "position", direction: "asc" }],
      });
      for (const { fields } of page.records) {
        const ticket = ticketQuerySummary(fields);
        if (!ticket || (!exact && !ticketDisplayTitle(ticket).toLowerCase().includes(query))) continue;
        selected.set(ticket.id, ticket);
        if (selected.size === limit) break;
      }
      if (!page.cursor) return undefined;
      cursor = page.cursor;
      revision = page.revision;
    }
    return cursor;
  };
  if (!input.cursor && query && (matchedIds.length || /-\d+$/.test(query))) {
    await collect(
      {
        any: [
          { field: "id", op: "in", value: matchedIds },
          { field: "shorthand", op: "eq", value: query.toUpperCase() },
        ],
      },
      true,
    );
  }
  const nextCursor = await collect(query ? { any } : undefined, false, input.cursor);
  const parents = await readTicketParentLookup(ctx, selected);
  const extensionId = plannerOwnerFor(ctx);
  const items = [...selected.values()].map((ticket) => {
    const resource = {
      ...ticketResourceReference(ticket, parents, extensionId),
      projectId: ctx.projectId,
      extensionId,
      icon: TICKET_RESOURCE_ICON,
    };
    return {
      id: ticket.id,
      label: ticketDisplayTitle(ticket),
      icon: TICKET_RESOURCE_ICON,
      target: ticketPageTarget(resource),
    };
  });
  return nextCursor ? { items, nextCursor } : { items };
};
