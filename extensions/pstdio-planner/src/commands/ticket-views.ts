import {
  type BoardViewCreate,
  type BoardViewUpdate,
  type CollectionPageRequest,
  defineCommand,
  l10n,
  params,
  type ViewFilterGroup,
  type ViewSort,
} from "@pstdio/sdk/extensions";
import { readStableTicketPage } from "../data/read-ticket-page";
import { readTicketDetails } from "../data/ticket-details";
import { ticketCollection } from "./ticket-collection";

const collection = ticketCollection.ref;
type Edit =
  | { action: "create"; input: BoardViewCreate }
  | { action: "update"; id: string; input: BoardViewUpdate }
  | { action: "delete"; id: string }
  | { action: "default"; id: string | null }
  | { action: "reorder"; ids: string[] };
export const savedTickets = defineCommand({
  id: "tickets.views",
  title: l10n("commands.ticketViews.title", "List saved ticket views"),
  readOnly: true,
  run: (ctx) => ctx.views.list(collection),
});
export const editTicketView = defineCommand({
  id: "tickets.views.edit",
  title: l10n("commands.editTicketView.title", "Edit a saved ticket view"),
  mutating: true,
  params: { edit: params.json<Edit, { required: true }>({ required: true }) },
  async run(ctx, { edit }) {
    switch (edit.action) {
      case "create":
        return ctx.views.create(collection, edit.input);
      case "update":
        return ctx.views.update(collection, edit.id, edit.input);
      case "delete":
        await ctx.views.remove(collection, edit.id);
        return null;
      case "default":
        await ctx.views.setDefault(collection, edit.id);
        return null;
      case "reorder":
        await ctx.views.reorder(collection, edit.ids);
        return null;
      default:
        throw Error("Invalid saved view operation");
    }
  },
});
export const ticketDetailsCommand = defineCommand({
  id: "tickets.details",
  title: l10n("commands.ticketDetails.title", "Read ticket details and relationships"),
  readOnly: true,
  params: {
    page: params.json<CollectionPageRequest, { required: true }>({ required: true }),
    filter: params.json<ViewFilterGroup>(),
    sorts: params.json<ViewSort[]>(),
    groups: params.list(),
    relationships: params.boolean(),
    reviews: params.boolean(),
  },
  async run(ctx, input) {
    const { page } = input;
    if (
      !Number.isSafeInteger(page.limit) ||
      page.limit < 1 ||
      page.limit > 100 ||
      !Number.isSafeInteger(page.offset) ||
      page.offset < 0 ||
      !Array.isArray(page.fields)
    )
      throw Error("Invalid ticket page");
    return readStableTicketPage(
      page.cursor !== undefined || page.revision !== undefined,
      () =>
        readTicketDetails(ctx, {
          ...input,
          groups: input.groups ?? [],
          relationships: !!input.relationships,
          reviews: !!input.reviews,
        }),
      ctx.signal,
    );
  },
});
