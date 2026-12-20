import type { JsonValue } from "@pstdio/sdk/extensions";
import type { TicketContext } from "./ticket-identity";
import type { TicketSummary } from "./ticket-summary";
import type { StoredTicketTags } from "./types";

export const ticketSummaryFields = [
  "id",
  "shorthand",
  "title",
  "parentId",
  "archived",
  "statusId",
  "tags",
  "createdAt",
  "updatedAt",
  "dependsOn",
];
export const ticketQuerySummary = (fields: Record<string, JsonValue>): TicketSummary | undefined => {
  if (typeof fields.id !== "string" || typeof fields.shorthand !== "string") return undefined;
  return {
    id: fields.id,
    shorthand: fields.shorthand,
    title: typeof fields.title === "string" ? fields.title : "",
    parentId: typeof fields.parentId === "string" ? fields.parentId : null,
    archived: fields.archived === true,
    statusId: typeof fields.statusId === "string" ? fields.statusId : null,
    tags:
      fields.tags && typeof fields.tags === "object" && !Array.isArray(fields.tags)
        ? (fields.tags as StoredTicketTags)
        : {},
    createdAt: typeof fields.createdAt === "string" ? fields.createdAt : "",
    updatedAt: typeof fields.updatedAt === "string" ? fields.updatedAt : "",
    dependsOn: Array.isArray(fields.dependsOn) ? (fields.dependsOn as string[]) : [],
  };
};

export const numberedSummaries = async (
  ctx: TicketContext,
  rowsToRead: readonly { fields: Record<string, JsonValue> }[],
) => {
  const tickets = [];
  for (let offset = 0; offset < rowsToRead.length; offset += 100) {
    const rows = rowsToRead.slice(offset, offset + 100);
    const ids = rows.map(({ fields }) => String(fields.logical));
    const identities = await ctx.resources.identityMany({ kind: "ticket", ids });
    for (const [index, { fields }] of rows.entries()) {
      const identity = identities[index];
      if (!identity) continue;
      const ticket = ticketQuerySummary({ ...fields, id: identity.id, shorthand: identity.shorthand });
      if (ticket) tickets.push(ticket);
    }
  }
  return tickets;
};
