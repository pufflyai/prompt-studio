import { readCollectionPage } from "@pstdio/sdk/data";
import { ticketViewComputedFields } from "./ticket-view-fields";
import { prepareTicketViewQuery, type TicketQueryContext, type TicketSelection } from "./ticket-view-selection";

type TicketViewScope = Awaited<ReturnType<typeof prepareTicketViewQuery>>["scope"];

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

// Keep the full scope for filter statistics, but only evaluate fields used by this page.
export const readTicketRecords = async (ctx: TicketQueryContext, input: TicketSelection) => {
  const prepared = await prepareTicketViewQuery(ctx, input);
  const { scope } = prepared;
  const { records, page } = await readCollectionPage(ctx.storage, { ...scope, computed: pageComputedFields(scope) });
  return { records, page, prepared };
};
