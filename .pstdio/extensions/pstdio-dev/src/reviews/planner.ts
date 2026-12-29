import { commandRef, type ExtensionContextBase, type NavigationTarget, type Struct } from "@pstdio/sdk/extensions";
import type { RequestResponse, TicketRequest } from "./types";

const run = async <T>(ctx: ExtensionContextBase, id: string, params: Struct) => {
  const command = commandRef<Struct, T>({ extensionId: "pstdio.planner", id });
  const result = await ctx.commands.execute(command, { params });
  if (!result.ok) throw new Error(result.reason || "Planner is unavailable. Check that it is installed and enabled.");
  return result.value;
};

interface TicketPage {
  rows: { id: string; title: string; target?: NavigationTarget; resource: { shorthand?: string } }[];
}

interface RequestPage {
  requests: Omit<TicketRequest, "ticket">[];
  errors: string[];
  hasNext: boolean;
}

const pageSize = 100;

const waitingTickets = async (ctx: ExtensionContextBase) => {
  const rows: TicketPage["rows"] = [];
  const rules = [{ attributeId: "reviewRequests", condition: "is-any-of", value: ["requested"] }];
  for (;;) {
    const page = { limit: pageSize, offset: rows.length, fields: ["id", "title"], search: "" };
    const result = await run<TicketPage>(ctx, "query-tickets", {
      filter: { conjunction: "and", rules },
      sorts: [],
      page,
    });
    rows.push(...result.rows);
    if (result.rows.length < pageSize) return rows;
  }
};

export const listRequests = async (ctx: ExtensionContextBase) => {
  const requests: TicketRequest[] = [];
  const errors: string[] = [];
  for (const ticket of await waitingTickets(ctx)) {
    let offset = 0;
    for (;;) {
      const page = await run<RequestPage>(ctx, "review-requests.list", { ticket: ticket.id, openOnly: true, offset });
      for (const { id, title, instructions, requestedAt, request } of page.requests) {
        const { title: name, target, resource } = ticket;
        const owner = { id: ticket.id, label: resource.shorthand ?? name, title: name, target };
        requests.push({ id, title, instructions, requestedAt, request, ticket: owner });
      }
      errors.push(...page.errors);
      if (!page.hasNext) break;
      offset += page.requests.length + page.errors.length;
    }
  }
  requests.sort((a, b) => a.requestedAt.localeCompare(b.requestedAt));
  return { requests, errors };
};

export const answerRequest = async (ctx: ExtensionContextBase, requestId: string, response: RequestResponse) => {
  await run(ctx, "review", { requestId, response });
  return { requestId };
};
