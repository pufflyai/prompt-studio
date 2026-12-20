import type {
  CollectionPage,
  KanbanRendererQueryParams,
  RecordModelCursor,
  RecordModelReadAt,
  RecordModelSummary,
} from "@pstdio/sdk/extensions";
import { simpleBoardRules } from "./board-filter";
import { boardGroups, groupSummary } from "./board-groups";
import { boardModel, planningFields } from "./board-model";
import { reviewLinkProjectionFields } from "./review-link-projections";
import { readTicketFilterStatistics } from "./ticket-filter-statistics";
import { commandFields } from "./ticket-scope";
import type { BoardView, TicketQueryContext } from "./ticket-view-selection";

const planName = (base: string, sorts?: KanbanRendererQueryParams["sorts"]) => {
  const first = sorts?.[0];
  if (!first) return base;
  const key = first.attributeId === "milestoneDate" ? "milestoneDay" : first.attributeId;
  const plan = `${base}-${key}-${first.direction}`;
  if (!Object.hasOwn(boardModel.plans, plan) || sorts.length > 1) throw new Error("Unsupported Planner board order");
  return plan;
};
export const readBoardPage = async (
  ctx: TicketQueryContext,
  view: BoardView,
  input: Partial<KanbanRendererQueryParams>,
  options: { showLinkedResources: boolean; includeFilterStatistics: boolean },
) => {
  const models = ctx.storage.records.readModels;
  const { page } = input;
  const at = page?.revision as RecordModelReadAt | undefined;
  const { parameters } = view;
  const prepared = await models.prepare({ bundle: boardModel.id, parameters, at });
  try {
    const { binding } = prepared;
    const simple = simpleBoardRules(parameters.rules) && simpleBoardRules(parameters.search);
    const prefix = simple ? "basic-" : "";
    const before = parameters.rules.length ? `${prefix}filtered` : "all";
    let base = before;
    if (parameters.search.length) base = prefix + (before === "all" ? "searched" : "both");
    const collapsed = parameters.visibility.hideEmpty || Object.keys(parameters.visibility.hidden).length > 0;
    const plan = planName(collapsed ? `visible-${base}` : base, input.sorts);
    const selected = await models.select({ binding, plan, at });
    const { selection, at: revision } = selected;
    const population = collapsed ? (await models.select({ binding, plan: base, at: revision })).selection : selection;
    const counts = new Map<string, Promise<RecordModelSummary>>();
    const summarize = (summary: string) => {
      const cached = counts.get(summary);
      if (cached) return cached;
      const result = models.summarize({ selection: population, summary });
      counts.set(summary, result);
      return result;
    };
    const countTag = async (token: string, single: boolean) => {
      const tagged = await models.select({
        binding,
        plan: `${base}-${single ? "single" : "tag"}`,
        args: { tokens: [token] },
        at: revision,
      });
      return (await models.summarize({ selection: tagged.selection, summary: "count" })).count;
    };
    const fields = [
      ...commandFields,
      ...planningFields.filter((key) => !page || page.fields.includes(key)),
      ...(options.showLinkedResources ? reviewLinkProjectionFields : []),
    ];
    const window = await models.project({
      selection,
      fields,
      limit: page?.limit ?? 100,
      ...(page?.cursor ? { after: page.cursor as RecordModelCursor } : { offset: page?.offset ?? 0 }),
    });
    const summary = await summarize(groupSummary(parameters));
    let total = summary.count;
    if (parameters.search.length) {
      const filtered = await models.select({ binding, plan: before, at: revision });
      total = (await models.summarize({ selection: filtered.selection, summary: "count" })).count;
    }
    const groups = boardGroups(parameters, summary);
    const result: CollectionPage = {
      revision,
      cursor: window.after ?? null,
      total,
      filteredTotal: collapsed ? (await models.summarize({ selection, summary: "count" })).count : summary.count,
      groups,
    };
    if (options.includeFilterStatistics && summary.count)
      result.statistics = await readTicketFilterStatistics(view, summary.count, summarize, countTag);
    return { page: result, records: window.rows };
  } finally {
    await prepared.close();
  }
};
