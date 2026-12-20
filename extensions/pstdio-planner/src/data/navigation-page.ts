import type { JsonObject, RecordModelCursor } from "@pstdio/sdk/extensions";
import { migratePlannerStorage } from "./migrate-storage";
import { normalizeTicketDependencies } from "./ticket-dependencies";
import type { TicketContext } from "./ticket-identity";
import { ticketOrderModel } from "./ticket-order-model";
import { numberedSummaries } from "./ticket-query-summary";
import type { Ticket } from "./types";

const dependencyIds = async (ctx: TicketContext, ticket: Ticket) => {
  const refs = [...new Set(normalizeTicketDependencies(ticket.dependsOn))];
  const ids = new Set<string>();
  for (let offset = 0; offset < refs.length; offset += 100) {
    const batch = refs.slice(offset, offset + 100);
    const identities = await ctx.resources.identityMany({ kind: "ticket", ids: batch });
    for (const [index, ref] of batch.entries()) {
      if (identities[index]) ids.add(ref);
      else {
        const matches = await ctx.resources.findByShorthand({ kind: "ticket", shorthand: ref.toUpperCase() });
        for (const match of matches) ids.add(match.id);
      }
    }
  }
  return [...ids];
};

export const queryTicketNavigationPage = async (
  ctx: TicketContext,
  ticket: Ticket,
  section: "sub-tickets" | "required-by" | "depends-on",
  cursor?: string,
) => {
  await migratePlannerStorage(ctx);
  const args: JsonObject = {};
  if (section === "sub-tickets") args.parent = ticket.id;
  else if (section === "required-by") args.refs = [ticket.id, ticket.shorthand, ...(ticket.aliases ?? [])];
  else {
    const ids = await dependencyIds(ctx, ticket);
    if (!ids.length) return { tickets: [], nextCursor: undefined };
    args.ids = ids;
  }
  const models = ctx.storage.records.readModels;
  const prepared = await models.prepare({ bundle: ticketOrderModel.id });
  try {
    const { selection } = await models.select({ binding: prepared.binding, plan: section, args });
    const page = await models.project({ selection, limit: 100, after: cursor as RecordModelCursor | undefined });
    return { tickets: await numberedSummaries(ctx, page.rows), nextCursor: page.after ?? undefined };
  } finally {
    await prepared.close();
  }
};
