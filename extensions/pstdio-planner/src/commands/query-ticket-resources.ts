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

const searchPredicates = async (ctx: QueryArgs[0], query: string) => {
  if (!query) return {};
  const matches = await ctx.resources.findByShorthand({ kind: "ticket", shorthand: query.toUpperCase() });
  const matchedIds = matches.map(({ id }) => id);
  const [prefix, suffix] = query.split(/ (.*)/s);
  const any: StoragePredicate[] = [contains("title", query), contains("shorthand", query)];
  if (suffix !== undefined) any.push({ all: [contains("shorthand", prefix), contains("title", suffix)] });

  const exact: StoragePredicate | undefined =
    matchedIds.length || /-\d+$/.test(query)
      ? {
          any: [
            { field: "id", op: "in", value: matchedIds },
            { field: "shorthand", op: "eq", value: query.toUpperCase() },
          ],
        }
      : undefined;
  const text: StoragePredicate = exact ? { all: [{ any }, { not: exact }] } : { any };
  return { exact, text };
};

export const queryTicketResources = async (ctx: QueryArgs[0], input: QueryArgs[1] & { cursor?: string }) => {
  const query = (input.query ?? "").trim().toLowerCase();
  const limit = Math.min(input.limit ?? 100, 100);
  if (limit <= 0) return { items: [] };
  await ensureTicketStorage(ctx);
  const index = await boardTicketIndex(ctx.storage);
  const { exact, text } = await searchPredicates(ctx, query);
  // Search the same active index as the board, without computing card badges and linked resources per keystroke.
  const selected = new Map<string, TicketSummary>();
  const visible = (ticket: TicketSummary | undefined, phase: "exact" | "matches"): ticket is TicketSummary =>
    !!ticket && (phase === "exact" || ticketDisplayTitle(ticket).toLowerCase().includes(query));
  const orderBy: { field: string; direction: "asc" | "desc" }[] = [{ field: "position", direction: "asc" }];
  if (!query) orderBy.unshift({ field: "updatedInstant", direction: "desc" });
  const collect = async (predicate: StoragePredicate | undefined, phase: "exact" | "matches", start?: string) => {
    let cursor = start,
      revision: string | undefined;
    while (true) {
      // If exact matches filled the page, look ahead without consuming the first title match.
      const page = await ctx.storage.records.query({
        index,
        fields: ["id", "shorthand", "title", "parentId"],
        limit: Math.max(1, limit - selected.size),
        cursor,
        revision,
        where: activeMatches(predicate),
        orderBy,
      });
      for (const { fields } of page.records) {
        const ticket = ticketQuerySummary(fields);
        if (!visible(ticket, phase)) continue;
        if (selected.size === limit) return cursor ?? "matches";
        selected.set(ticket.id, ticket);
      }
      if (!page.cursor) return undefined;
      if (selected.size === limit) return page.cursor;
      cursor = page.cursor;
      revision = page.revision;
    }
  };
  // Exact and text matches are disjoint, including across requests with a one-item limit.
  const resumeExact = input.cursor?.startsWith("exact:");
  let nextCursor: string | undefined;
  if (exact && (!input.cursor || resumeExact)) {
    const more = await collect(exact, "exact", input.cursor?.slice(6));
    if (more) nextCursor = `exact:${more}`;
  }
  if (!nextCursor) {
    const start = resumeExact || input.cursor === "matches" ? undefined : input.cursor;
    nextCursor = await collect(text, "matches", start);
  }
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
