import type { ExtensionContextBase, KanbanRendererQueryParams } from "@pstdio/sdk/extensions";
import { ticketPlanningAttributes } from "../milestones/attributes";
import { addDays } from "../milestones/days";
import { readMilestones, storedMilestones } from "../milestones/store";
import { sortedBySortOrder } from "../utils/sort";
import { boardFilterInputs } from "./board-filter";
import { boardGroupInputs } from "./board-groups";
import { readStatusDefinitions, readTagDefinitions } from "./definition-query";
import { buildTicketAttributes } from "./mappers";
import { milestoneStates } from "./milestone-progress";
import { ensureTicketStorage } from "./read-migrated-tickets";
import { ensureDefaultStatuses, ensureDefaultTags } from "./seed";
import { boardRevision } from "./ticket-board-fields";
import { singleSelectInputs } from "./ticket-filter-statistics";
import { readWorkflowStatuses, usableWorkflowStatuses } from "./workflow-statuses";
export type TicketQueryContext = Pick<
  ExtensionContextBase,
  "files" | "projectId" | "storage" | "settings" | "resources" | "extensionId"
>;

const flags = (ids: string[]) => Object.fromEntries(ids.map((id) => [id, true]));
export const prepareTicketViewQuery = async (ctx: TicketQueryContext, input: Partial<KanbanRendererQueryParams>) => {
  await ensureTicketStorage(ctx);
  await Promise.all([ensureDefaultStatuses(ctx.storage), ensureDefaultTags(ctx.storage), readMilestones(ctx.storage)]);
  const revision = await boardRevision(ctx);
  const [definitions, statuses, metadata] = await Promise.all([
    readTagDefinitions(ctx.storage),
    readStatusDefinitions(ctx.storage),
    storedMilestones(ctx.storage),
  ]);
  const workflow = usableWorkflowStatuses(await readWorkflowStatuses(ctx, statuses));
  const tags = sortedBySortOrder(definitions);
  const attributes = [...buildTicketAttributes(statuses, tags), ...ticketPlanningAttributes(metadata.deadlines)];
  const browser = input.page?.viewer;
  const { locale, timeZone } = browser ?? Intl.DateTimeFormat().resolvedOptions();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone }).format(browser ? new Date(browser.now) : new Date());
  const dates = Object.fromEntries(metadata.deadlines.map((d) => [d.id, d.date]));
  const done = flags(workflow.completedStatusIds);
  const states = await milestoneStates(ctx.storage, dates, done, today);
  const due = flags(metadata.deadlines.filter((d) => d.date <= addDays(today, 7)).map((d) => d.id));
  const parameters = {
    viewer: { locale, timeZone },
    singleSelect: singleSelectInputs(tags),
    locale,
    dates,
    states,
    due,
    done,
    blocked: flags(workflow.blockedStatusIds),
    ...boardGroupInputs(input, tags, attributes),
    ...(await boardFilterInputs(ctx, input, tags, today, attributes)),
  };
  return { parameters, attributes, tags, statuses, workflow, metadata, revision };
};
export type BoardView = Awaited<ReturnType<typeof prepareTicketViewQuery>>;
