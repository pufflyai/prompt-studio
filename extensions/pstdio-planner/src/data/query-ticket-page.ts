import { readCollectionPage } from "@pstdio/sdk/data";
import type { CollectionPageRequest, ViewFilterGroup, ViewSort } from "@pstdio/sdk/extensions";
import { readStableTicketPage } from "./read-ticket-page";
import { plannerOwnerFor } from "./ticket-identity";
import { ticketValueField, ticketViewComputedFields } from "./ticket-view-fields";
import { previewTicketViewQuery, type TicketQueryContext } from "./ticket-view-selection";

type TicketViewScope = Awaited<ReturnType<typeof previewTicketViewQuery>>["scope"];

// Do not inspect relationships belonging only to unselected attributes.
const pageComputedFields = (scope: TicketViewScope) =>
  ticketViewComputedFields(scope.computed ?? {}, [
    ...(scope.fields ?? Object.keys(scope.computed ?? {})).map((field) => ({ field })),
    ...(scope.groups ?? []).map(({ indexField }) => ({ field: indexField })),
    scope.where,
    scope.search,
    scope.visible,
    scope.orderBy,
  ]);

export const readTicketRecords = (ctx: TicketQueryContext, scope: TicketViewScope) =>
  readCollectionPage(ctx.storage, { ...scope, computed: pageComputedFields(scope) });

export interface TicketPageInput {
  fields: string[];
  filter?: ViewFilterGroup;
  sorts?: ViewSort[];
  groups?: string[];
  search?: string;
  searchFields?: string[];
  page: Pick<CollectionPageRequest, "offset" | "limit" | "cursor" | "revision">;
}

export const queryTicketRecords = (ctx: TicketQueryContext, input: TicketPageInput, signal: AbortSignal) => {
  const { fields, filter, sorts, groups, search = "", searchFields } = input;
  const { cursor, revision, offset, limit } = input.page;
  if (sorts && sorts.length > 1) throw new Error("Only one ticket sort is supported");
  if (!Number.isSafeInteger(limit)) throw new Error("Invalid ticket limit");
  if (!Number.isSafeInteger(offset) || offset < 0) throw new Error("Invalid ticket offset");
  return readStableTicketPage(
    cursor !== undefined || revision !== undefined,
    async () => {
      const prepared = await previewTicketViewQuery(ctx, {
        filter,
        sorts,
        groups,
        page: { cursor, revision, offset, limit, fields, search, searchFields },
      });
      const { records, page } = await readTicketRecords(ctx, prepared.scope);
      const rows = records.map(({ fields: record }) => {
        const id = String(record.id);
        const resource = {
          type: "ticket",
          projectId: ctx.projectId,
          extensionId: plannerOwnerFor(ctx),
          id,
          shorthand: String(record.shorthand),
        };
        const values = Object.fromEntries(
          fields.map((key) => [key, record[ticketValueField(prepared.fields, key)] ?? null]),
        );
        return { id, resource, values };
      });
      return { rows, page };
    },
    signal,
  );
};
