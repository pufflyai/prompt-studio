import type { CommandContext, JsonObject, RecordModelCursor } from "@pstdio/sdk/extensions";
import { readTagDefinitions } from "./definition-query";
import { ensureTicketStorage } from "./read-migrated-tickets";
import { requireTickets, resolveStatusId, resolveTagOptionIds } from "./resolve";
import { seedDefaultStatuses, seedDefaultTags } from "./seed";
import { navigationModel } from "./ticket-order-model";
import { numberedSummaries } from "./ticket-query-summary";
import { commandFields, commandPlanName } from "./ticket-scope";

export const ticketCommandPage = async (
  ctx: CommandContext,
  input: {
    status?: string;
    tags?: string[];
    parent?: string;
    archived?: boolean;
    draft?: boolean;
    includeDraft?: boolean;
    limit?: number;
    cursor?: string;
  },
) => {
  await ensureTicketStorage(ctx);
  await Promise.all([seedDefaultStatuses(ctx.storage), seedDefaultTags(ctx.storage)]);
  const args: JsonObject = { archived: !!input.archived };
  if (!input.includeDraft) args.draft = !!input.draft;
  if (input.status) args.status = await resolveStatusId(ctx.storage, input.status);
  if (input.parent) args.parents = (await requireTickets(ctx, input.parent)).map(({ id }) => id);
  const parameters: JsonObject = {};
  if (input.tags?.length) {
    const ids = await resolveTagOptionIds(ctx.storage, input.tags);
    args.options = ids;
    const definitions = await readTagDefinitions(ctx.storage);
    const requested = new Set(ids);
    parameters.tagOptions = Object.fromEntries(
      definitions.flatMap((tag) =>
        tag.options.filter((option) => requested.has(option.id)).map(({ id }) => [JSON.stringify([tag.id, id]), id]),
      ),
    );
  }
  const models = ctx.storage.records.readModels;
  const options = { signal: ctx.signal };
  const prepared = await models.prepare({ bundle: navigationModel.id, parameters }, options);
  try {
    const { selection, at } = await models.select(
      { binding: prepared.binding, plan: commandPlanName(args), args },
      options,
    );
    const total = await models.summarize({ selection, summary: "count" }, options);
    const page = await models.project(
      {
        selection,
        fields: commandFields,
        limit: input.limit ?? 100,
        after: input.cursor as RecordModelCursor | undefined,
      },
      options,
    );
    const tickets = await numberedSummaries(ctx, page.rows);
    return { tickets, total: total.count, cursor: page.after ?? null, revision: at };
  } finally {
    await prepared.close();
  }
};
