import type { CommandContext } from "@pstdio/sdk/extensions";
import { pendingReviewRequest } from "./review-query-indexes";
import { preparePlannerIndexes } from "./storage-indexes";
import { normalizeTicketDependencies } from "./ticket-dependencies";
import { readTicketDependencyClosure } from "./ticket-dependency-reads";
import { readCompletedStatusIds } from "./workflow-statuses";

type ReadinessContext = Pick<CommandContext, "storage" | "resources" | "settings">;
type ClosureTicket = Awaited<ReturnType<typeof readTicketDependencyClosure>>["tickets"][number];

export type ReadinessWarning =
  | { ticket: string; reason: "not-completed" | "dependency-missing" | "dependency-cycle"; message: string }
  | { request: string; reason: "open-request"; message: string };

// The walk covers the whole closure: every missing reference and every cycle is reported once.
const walkDependencies = (target: ClosureTicket, tickets: ClosureTicket[], resolved: Map<string, string>) => {
  const byId = new Map(tickets.map((ticket) => [ticket.id, ticket] as const));
  const lookup = (ref: string) => byId.get(resolved.get(ref) ?? ref);
  const visited = new Set<string>();
  const visiting = new Set<string>();
  const problems = new Map<string, ReadinessWarning>();
  const visit = (ticket: ClosureTicket) => {
    if (visited.has(ticket.id)) return;
    visiting.add(ticket.id);
    for (const ref of normalizeTicketDependencies(ticket.dependsOn)) {
      const dependency = lookup(ref);
      if (!dependency) {
        if (!problems.has(`missing:${ref}`))
          problems.set(`missing:${ref}`, {
            ticket: ref,
            reason: "dependency-missing",
            message: `Prerequisite ${ref} does not exist.`,
          });
      } else if (visiting.has(dependency.id)) {
        if (!problems.has(`cycle:${dependency.id}`))
          problems.set(`cycle:${dependency.id}`, {
            ticket: dependency.shorthand,
            reason: "dependency-cycle",
            message: `Prerequisites form a cycle through ${dependency.shorthand}.`,
          });
      } else visit(dependency);
    }
    visiting.delete(ticket.id);
    visited.add(ticket.id);
  };
  visit(target);
  const direct = normalizeTicketDependencies(target.dependsOn).flatMap((ref) => lookup(ref) ?? []);
  return { problems: [...problems.values()], direct, reachable: tickets.filter(({ id }) => visited.has(id)) };
};

const readOpenRequestIds = async (ctx: ReadinessContext, ticketIds: string[]) => {
  await preparePlannerIndexes(ctx.storage);
  const ids: string[] = [];
  for (let offset = 0; offset < ticketIds.length; offset += 100) {
    let cursor: string | undefined;
    do {
      const page = await ctx.storage.records.query({
        index: "review-request-state",
        where: {
          all: [{ field: "ticketId", op: "in", value: ticketIds.slice(offset, offset + 100) }, pendingReviewRequest],
        },
        fields: ["id"],
        limit: 100,
        cursor,
      });
      // An unreadable record may lack its ID; it still needs a person.
      for (const { fields, recordId } of page.records) ids.push(typeof fields.id === "string" ? fields.id : recordId);
      cursor = page.cursor ?? undefined;
    } while (cursor);
  }
  return ids;
};

/** Warnings for starting work: unfinished prerequisites and open requests on the ticket or its prerequisites. */
export async function readReadinessWarnings(ctx: ReadinessContext, ticketRef: string) {
  const [{ selected, tickets, resolved }, completedIds] = await Promise.all([
    readTicketDependencyClosure(ctx, ticketRef),
    readCompletedStatusIds(ctx),
  ]);
  if (!selected) throw new Error(`Unknown ticket "${ticketRef}"`);
  const completed = new Set(completedIds);
  const { problems, direct, reachable } = walkDependencies(selected, tickets, resolved);
  const requests = await readOpenRequestIds(
    ctx,
    reachable.map(({ id }) => id),
  );
  const warnings: ReadinessWarning[] = [
    ...problems,
    ...direct
      .filter(({ statusId }) => !completed.has(statusId ?? ""))
      .map(({ shorthand }) => ({
        ticket: shorthand,
        reason: "not-completed" as const,
        message: `Prerequisite ${shorthand} is not completed.`,
      })),
    ...requests.map((request) => ({
      request,
      reason: "open-request" as const,
      message: `Request ${request} is waiting for an answer.`,
    })),
  ];
  return { ticket: selected, warnings };
}
