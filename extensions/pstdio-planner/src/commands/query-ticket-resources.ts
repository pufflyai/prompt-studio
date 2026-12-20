import type { CommandPaletteResourceContribution, RecordModelCursor, RecordModelReadAt } from "@pstdio/sdk/extensions";
import { TICKET_RESOURCE_ICON } from "../data/mappers";
import { ensureTicketStorage } from "../data/read-migrated-tickets";
import { ticketPageTarget } from "../data/ticket-page-target";
import { numberedSummaries } from "../data/ticket-query-summary";
import {
  plannerOwnerFor,
  readTicketParentLookup,
  ticketDisplayTitle,
  ticketResourceReference,
} from "../data/ticket-resource-hierarchy";
import { suggestionFields, suggestionModel } from "../data/ticket-suggestions";
import type { TicketSummary } from "../data/ticket-summary";

type QueryArgs = Parameters<CommandPaletteResourceContribution["query"]>;

export const queryTicketResources = async (ctx: QueryArgs[0], input: QueryArgs[1] & { cursor?: string }) => {
  const query = (input.query ?? "").trim().toLowerCase();
  const limit = Math.min(input.limit ?? 100, 100);
  if (limit <= 0) return { items: [] };
  await ensureTicketStorage(ctx);
  const exact = query ? await ctx.resources.findByShorthand({ kind: "ticket", shorthand: query.toUpperCase() }) : [];
  const ids = Object.fromEntries(exact.map(({ id }) => [id, true]));
  // The number may supply the first word, or part of it. Check the fully
  // resolved display label after fetching the bounded candidate projection.
  const [first, rest] = query.split(/ (.*)/s);
  const term = /^[a-z0-9-]+$/.test(first) ? (rest ?? "") : query;
  const models = ctx.storage.records.readModels;
  const prepared = await models.prepare({ bundle: suggestionModel.id, parameters: { ids, term } });
  const selected = new Map<string, TicketSummary>();
  let nextCursor: string | undefined;
  let revision: RecordModelReadAt;
  try {
    const { selection, at } = await models.select({ binding: prepared.binding, plan: query ? "matches" : "recent" });
    revision = at;
    const read = (after: string | undefined, size: number) =>
      models.project({
        selection,
        fields: suggestionFields,
        limit: size,
        after: after as RecordModelCursor | undefined,
      });
    nextCursor = await fillPage(
      ctx,
      selected,
      read,
      input.cursor,
      limit,
      !!query,
      (ticket) => Object.hasOwn(ids, ticket.id) || ticketDisplayTitle(ticket).toLowerCase().includes(query),
    );
  } finally {
    await prepared.close();
  }
  const parents = await readTicketParentLookup(ctx, selected);
  await models.validate({ at: revision });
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

async function fillPage(
  ctx: QueryArgs[0],
  selected: Map<string, TicketSummary>,
  read: (
    after: string | undefined,
    size: number,
  ) => ReturnType<QueryArgs[0]["storage"]["records"]["readModels"]["project"]>,
  cursor: string | undefined,
  limit: number,
  search: boolean,
  matches: (ticket: TicketSummary) => boolean,
) {
  do {
    const page = await read(cursor, search ? 100 : limit);
    const candidates = await numberedSummaries(ctx, page.rows);
    for (const ticket of candidates.filter(matches)) {
      if (selected.has(ticket.id)) continue;
      if (selected.size === limit) {
        // Reissue only the matched prefix to get the host's opaque continuation.
        const prefix = page.rows.findIndex((row) => row.fields.logical === ticket.id);
        return prefix ? (await read(cursor, prefix)).after : cursor;
      }
      selected.set(ticket.id, ticket);
    }
    cursor = page.after;
    if (!search && selected.size === limit) {
      return cursor;
    }
  } while (cursor);
  return undefined;
}
