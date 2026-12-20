import { migratePlannerStorage } from "./migrate-storage";
import { findStoredTicket } from "./resolve";
import { readReviewLinkProjections } from "./review-link-projections";
import { normalizeTicketDependencies } from "./ticket-dependencies";
import type { TicketContext } from "./ticket-identity";
import { ticketOrderPage } from "./ticket-order-model";

import type { Ticket } from "./types";

type DependencyTicket = Pick<
  Ticket,
  "id" | "shorthand" | "statusId" | "dependsOn" | "reviewLinks" | "updatedAt" | "blockedReason"
>;
const dependencyTicket = ({
  id,
  shorthand,
  statusId,
  dependsOn,
  reviewLinks,
  updatedAt,
  blockedReason,
}: Ticket): DependencyTicket => ({
  id,
  shorthand,
  statusId,
  dependsOn,
  reviewLinks,
  updatedAt,
  blockedReason,
});

const readDependencySummaries = async (ctx: TicketContext, ids: string[]) => {
  const [page, identities] = await Promise.all([
    ticketOrderPage(ctx.storage, "dependencies", 0, 300, { ids }),
    ctx.resources.identityMany({ kind: "ticket", ids }),
  ]);
  const numbers = new Map(
    identities.flatMap((identity) => (identity ? [[identity.id, identity.shorthand] as const] : [])),
  );
  const summaries = new Map<string, DependencyTicket>();
  for (const { fields } of page.rows) {
    const id = String(fields.logical);
    const shorthand = numbers.get(id);
    if (!shorthand || (summaries.has(id) && !fields.importedId)) continue;
    summaries.set(id, {
      id,
      shorthand,
      statusId: typeof fields.statusId === "string" ? fields.statusId : null,
      updatedAt: typeof fields.updatedAt === "string" ? fields.updatedAt : "",
      dependsOn: Array.isArray(fields.dependsOn) ? fields.dependsOn.filter((value) => typeof value === "string") : [],
      reviewLinks: readReviewLinkProjections(fields),
      blockedReason: typeof fields.blockedReason === "string" ? fields.blockedReason : undefined,
    });
  }
  return [...summaries.values()];
};

// Records which ticket ID each reference resolved to, so callers match shorthands the same way.
const readDependencyBatch = async (ctx: TicketContext, refs: string[], resolved: Map<string, string>) => {
  const records = await readDependencySummaries(ctx, refs);
  const found = new Set(records.map(({ id }) => id));
  const aliases: string[] = [];
  for (const ref of refs)
    if (found.has(ref)) resolved.set(ref, ref);
    else {
      const matches = await ctx.resources.findByShorthand({ kind: "ticket", shorthand: ref.trim().toUpperCase() });
      if (matches.length > 1) throw new Error(`Ticket "${ref}" matches several tickets. Use a ticket ID.`);
      if (matches[0]) {
        aliases.push(matches[0].id);
        resolved.set(ref, matches[0].id);
      }
    }
  return aliases.length ? [...records, ...(await readDependencySummaries(ctx, [...new Set(aliases)]))] : records;
};

const nextReferences = (pending: DependencyTicket[], tickets: Map<string, DependencyTicket>, seen: Set<string>) => {
  const refs: string[] = [];
  for (const ticket of pending) {
    if (tickets.has(ticket.id)) continue;
    tickets.set(ticket.id, ticket);
    for (const dependency of normalizeTicketDependencies(ticket.dependsOn)) {
      if (seen.has(dependency) || tickets.has(dependency)) continue;
      seen.add(dependency);
      refs.push(dependency);
    }
  }
  return refs;
};

/** Read only the graph reachable from this ticket, including completed prerequisites. */
export const readTicketDependencyClosure = async (ctx: TicketContext, ref: string, selectedTicket?: Ticket) => {
  const stored = selectedTicket ?? (await findStoredTicket(ctx, ref));
  const selected = stored ? dependencyTicket(stored) : undefined;
  const tickets = new Map<string, DependencyTicket>();
  const seen = new Set<string>();
  const resolved = new Map<string, string>();
  let pending = selected ? [selected] : [];
  await migratePlannerStorage(ctx);
  while (pending.length) {
    const refs = nextReferences(pending, tickets, seen);
    pending = [];
    for (let offset = 0; offset < refs.length; offset += 100) {
      pending.push(...(await readDependencyBatch(ctx, refs.slice(offset, offset + 100), resolved)));
    }
  }
  return { selected, tickets: [...tickets.values()], resolved };
};
